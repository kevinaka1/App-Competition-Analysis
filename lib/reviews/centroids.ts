import { OpenAIEmbeddings } from '@langchain/openai';
import { kmeans } from 'ml-kmeans';
import OpenAI from 'openai';

export interface ReviewClusterInput {
    appIndex: number;
    clusterId: number;
    mentions: number;
    centroidReview: string;
    exampleReview: string;
    topReviews: string[];
    reviews: ClusterReview[];
}

export interface ClusterReview {
    id: string;
    store: 'appleStore' | 'googlePlay';
    score: number;
    title: string | null;
    text: string;
    createdAt: string | null;
}

export interface ReviewClusterTheme {
    appIndex: number;
    clusterId: number;
    summary: string;
    exampleReview: string;
    mentions: number;
    reviews: ClusterReview[];
}

/** Embed review text with OpenAI and use k-means to find nearby review groups. */
export async function clusterReviews(
    inputReviews: ClusterReview[],
    requestedClusters = 3,
    appIndex = 0
): Promise<ReviewClusterInput[]> {
    const reviews = inputReviews.map((review) => ({
        review,
        text: [review.title, review.text].filter(Boolean).join('\n').trim(),
        displayText: review.text.trim()
    })).filter(({ text }) => Boolean(text));
    if (!reviews.length) return [];

    const clusterCount = Math.min(requestedClusters, reviews.length);
    if (reviews.length === 1) {
        return [{ appIndex, clusterId: 0, mentions: 1, centroidReview: reviews[0].text, exampleReview: reviews[0].displayText, topReviews: [reviews[0].text], reviews: [reviews[0].review] }];
    }

    const embeddings = new OpenAIEmbeddings({
        model: 'text-embedding-3-small',
        batchSize: 128
    });
    const vectors = await embeddings.embedDocuments(reviews.map(({ text }) => text));
    const result = kmeans(vectors, clusterCount, { initialization: 'kmeans++' });
    const grouped = Array.from({ length: clusterCount }, () => [] as Array<{ review: string; displayText: string; distance: number; sourceReview: ClusterReview }>);

    reviews.forEach(({ review, text, displayText }, index) => {
        const clusterId = result.clusters[index];
        grouped[clusterId].push({ review: text, displayText, distance: result.distance(vectors[index], result.centroids[clusterId]), sourceReview: review });
    });

    // Reason: k-means can leave a requested bucket empty when several reviews share near-identical embeddings.
    for (const emptyCluster of grouped.filter((cluster) => cluster.length === 0)) {
        const donor = grouped.reduce((largest, cluster) => cluster.length > largest.length ? cluster : largest, [] as typeof grouped[number]);
        if (donor.length <= 1) break;
        const farthestReviewIndex = donor.reduce((farthest, review, index) => review.distance > donor[farthest].distance ? index : farthest, 0);
        emptyCluster.push(donor.splice(farthestReviewIndex, 1)[0]);
    }

    return grouped.map((cluster, clusterId) => {
        const closestReviews = [...cluster].sort((a, b) => a.distance - b.distance).slice(0, 5);
        return {
            appIndex,
            clusterId,
            mentions: cluster.length,
            centroidReview: closestReviews[0].review,
            exampleReview: closestReviews[0].displayText,
            topReviews: closestReviews.map(({ review }) => review),
            reviews: cluster.map(({ sourceReview }) => sourceReview).slice(0, 200)
        };
    }).filter((cluster) => cluster.mentions > 0);
}

/** Ask OpenAI for a short theme phrase for each app-specific group of centroid-nearest reviews. */
export async function summarizeReviewClusters(clusters: ReviewClusterInput[]): Promise<Record<string, ReviewClusterTheme>> {
    if (!clusters.length) return {};
    if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not configured.');

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await openai.responses.create({
        model: process.env.OPENAI_MODEL || 'gpt-5.5',
        reasoning: { effort: 'low' },
        text: {
            format: {
                type: 'json_schema',
                name: 'review_cluster_themes',
                strict: true,
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        summaries: {
                            type: 'array',
                            items: {
                                type: 'object',
                                additionalProperties: false,
                                properties: {
                                    appIndex: { type: 'integer' },
                                    clusterId: { type: 'integer' },
                                    summary: { type: 'string' }
                                },
                                required: ['appIndex', 'clusterId', 'summary']
                            }
                        }
                    },
                    required: ['summaries']
                }
            }
        },
        input: [
            {
                role: 'system',
                content: 'Name the shared topic in each combined group of mobile app reviews. Each group belongs to one appIndex. For every group, write a neutral, specific theme phrase of no more than 5 words. Do not infer details that are not supported by the reviews. Return exactly one summary for each provided appIndex and clusterId.'
            },
            {
                role: 'user',
                content: JSON.stringify(clusters.map(({ appIndex, clusterId, centroidReview, topReviews }) => ({
                    appIndex,
                    clusterId,
                    centroidReview,
                    closestReviews: topReviews
                })))
            }
        ]
    });

    const parsed = JSON.parse(response.output_text) as {
        summaries: Array<{ appIndex: number; clusterId: number; summary: string }>;
    };
    const keyFor = (appIndex: number, clusterId: number) => `${appIndex}:${clusterId}`;
    const summaries = new Map(parsed.summaries.map((item) => [keyFor(item.appIndex, item.clusterId), item.summary.trim()]));
    return Object.fromEntries(clusters.map(({ appIndex, clusterId, mentions, exampleReview, reviews }) => {
        const summary = summaries.get(keyFor(appIndex, clusterId));
        if (!summary || summary.split(/\s+/).length > 5) throw new Error(`OpenAI returned an invalid theme phrase for app ${appIndex}, cluster ${clusterId}.`);
        return [keyFor(appIndex, clusterId), { appIndex, clusterId, summary, exampleReview, mentions, reviews }];
    }));
}
