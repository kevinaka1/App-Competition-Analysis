'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { marketApi, MarketApiError, type ReviewStarScore, type SimilarAppResult, type ValidatedAppName } from '@/lib/market-client';
import { APP_CATEGORY_MAX_LENGTH, createSelectedAppsCategory } from '@/lib/app-category';
import { REVIEW_STAR_SCORES } from '@/lib/review-limits';
import {
  analysisProgressLabels,
  categoryInputValueForSnapshot,
  createReviewInputsFromValidatedApps,
  createAnalysisInput,
  createTemporarySnapshot,
  displayReviewText,
  formatMentions,
  guestSnapshotTransferKey,
  readGuestSnapshotTransfer,
  type AnalysisProgress,
  type GuestSnapshotTransfer
} from '@/lib/market-page-helpers';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { HistoryEntry, MarketSnapshot, MarketUser, ReviewTheme } from '@/types/market';

const INTERNAL_ERROR_MESSAGE = 'There was an internal error. Please try again.';
const MAX_APPS_TO_ANALYZE = 10;

function apiErrorMessage(error: unknown): string | null {
  return error instanceof MarketApiError ? INTERNAL_ERROR_MESSAGE : null;
}

export default function HomePage() {
  const [currentUser, setCurrentUser] = useState<MarketUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [guestSnapshots, setGuestSnapshots] = useState<MarketSnapshot[]>([]);
  const [importingGuestSnapshots, setImportingGuestSnapshots] = useState(false);
  const [guestTransferError, setGuestTransferError] = useState('');
  const guestTransferInFlight = useRef(false);
  const [inputMode, setInputMode] = useState<'apps' | 'category'>('category');
  const [appCategory, setAppCategory] = useState('');
  const [appsToAnalyze, setAppsToAnalyze] = useState(['']);
  const [validatedApps, setValidatedApps] = useState<ValidatedAppName[] | null>(null);
  const [appValidationError, setAppValidationError] = useState('');
  const [isValidatingApps, setIsValidatingApps] = useState(false);
  const [selectedReviewStars, setSelectedReviewStars] = useState<ReviewStarScore[]>([]);
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [selectedCompetitorId, setSelectedCompetitorId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [selectedReviewTheme, setSelectedReviewTheme] = useState<ReviewTheme | null>(null);
  const [page, setPage] = useState<'home' | 'explore'>('home');
  const [loading, setLoading] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress | null>(null);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState('');
  const [historyError, setHistoryError] = useState('');
  const charCount = appCategory.length;
  const isSelectedAppsSnapshot = snapshot?.category.description.startsWith('Apps: ') ?? false;

  function toast(message: string) {
    setToastMessage(message);
    window.setTimeout(() => setToastMessage(''), 2600);
  }

  function updateAppName(index: number, name: string) {
    setAppsToAnalyze((current) => current.map((appName, appIndex) => appIndex === index ? name : appName));
    setValidatedApps(null);
    setAppValidationError('');
  }

  function addAppName() {
    setAppsToAnalyze((current) => current.length < MAX_APPS_TO_ANALYZE ? [...current, ''] : current);
    setValidatedApps(null);
    setAppValidationError('');
  }

  function removeAppName(index: number) {
    setAppsToAnalyze((current) => current.length > 1 ? current.filter((_, appIndex) => appIndex !== index) : current);
    setValidatedApps(null);
    setAppValidationError('');
  }

  function beginSignIn() {
    try {
      const previousTransfer = readGuestSnapshotTransfer();
      const snapshots = new Map((previousTransfer?.snapshots ?? []).map((entry) => [entry.analysis.id, entry]));
      guestSnapshots.forEach((entry) => snapshots.set(entry.analysis.id, entry));
      if (snapshots.size > 0) {
        window.sessionStorage.setItem(guestSnapshotTransferKey, JSON.stringify({
          snapshots: [...snapshots.values()],
          completedAnalysisIds: previousTransfer?.completedAnalysisIds ?? []
        } satisfies GuestSnapshotTransfer));
      }
      window.location.assign('/login');
    } catch (error) {
      console.error('Could not prepare temporary analyses for sign-in.', error);
      toast('Could not prepare your temporary analyses. Please try again.');
    }
  }

  async function loadHistory() {
    try {
      setHistoryError('');
      setHistory(await marketApi.listHistory());
    } catch (error) {
      console.error('Could not load saved research:', error);
      setHistoryError(apiErrorMessage(error) ?? 'Could not load saved research. Try again.');
      setHistory([]);
    }
  }

  async function importGuestSnapshots() {
    if (guestTransferInFlight.current) return;
    const transfer = readGuestSnapshotTransfer();
    if (!transfer) return;
    const completed = new Set(transfer.completedAnalysisIds);
    const pendingSnapshots = transfer.snapshots.filter((entry) => !completed.has(entry.analysis.id));
    if (pendingSnapshots.length === 0) {
      window.sessionStorage.removeItem(guestSnapshotTransferKey);
      setGuestSnapshots([]);
      return;
    }

    let importedCount = 0;
    guestTransferInFlight.current = true;
    setImportingGuestSnapshots(true);
    setGuestTransferError('');
    try {
      for (const guestSnapshot of pendingSnapshots) {
        try {
          await marketApi.createAnalysis(createAnalysisInput(guestSnapshot));
        } catch (error) {
          console.error('Could not save a temporary guest analysis to the signed-in account.', error);
          setGuestSnapshots(pendingSnapshots);
          await loadHistory();
          setGuestTransferError(apiErrorMessage(error) ?? `Could not save all temporary analyses. ${importedCount ? `${importedCount} saved. ` : ''}Try again to save the rest.`);
          return;
        }

        importedCount += 1;
        completed.add(guestSnapshot.analysis.id);
        try {
          window.sessionStorage.setItem(guestSnapshotTransferKey, JSON.stringify({
            snapshots: transfer.snapshots,
            completedAnalysisIds: [...completed]
          } satisfies GuestSnapshotTransfer));
        } catch (error) {
          console.error('Could not update the temporary analysis transfer checkpoint.', error);
          await loadHistory();
          setGuestTransferError('An analysis was saved, but its transfer status could not be recorded. Check Your Work before retrying.');
          return;
        }
      }

      window.sessionStorage.removeItem(guestSnapshotTransferKey);
      setGuestSnapshots([]);
      await loadHistory();
      if (importedCount > 0) {
        toast(`${importedCount} temporary ${importedCount === 1 ? 'analysis was' : 'analyses were'} saved to Your Work.`);
      }
    } finally {
      guestTransferInFlight.current = false;
      setImportingGuestSnapshots(false);
    }
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('view') === 'explore') setPage('explore');
    marketApi.getCurrentUser().then(async (user) => {
      setCurrentUser(user);
      if (user) {
        await loadHistory();
        await importGuestSnapshots();
      }
      else {
        setHistory([]);
        setHistoryError('');
      }
    }).catch((error: unknown) => {
      console.error('Could not initialize market APIs:', error);
      setHistoryError(apiErrorMessage(error) ?? 'Account status could not be loaded. You can still explore as a guest.');
    }).finally(() => setAuthReady(true));
  }, []);

  function showHome() {
    setSelectedReviewTheme(null);
    setPage('home');
    setSnapshot(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showExplore() {
    setSelectedReviewTheme(null);
    setPage('explore');
    setSnapshot(null);
    setSelectedCompetitorId(null);
    setAppCategory('');
    setShowAll(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showSnapshot(next: MarketSnapshot | null) {
    if (!next) {
      toast('That saved snapshot could not be found.');
      return;
    }
    setSelectedReviewTheme(null);
    setSnapshot(next);
    setSelectedCompetitorId(next.competitors[0]?.id ?? null);
    setShowAll(false);
    const isSelectedAppsSnapshot = next.category.description.startsWith('Apps: ');
    const savedCategory = categoryInputValueForSnapshot(next.category.description);
    setAppCategory(savedCategory);
    if (!savedCategory && !isSelectedAppsSnapshot) {
      toast('This older snapshot used an app description. Enter a category to create a category-based analysis.');
    }
    setPage('explore');
    window.setTimeout(() => document.getElementById('results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  async function openHistory(entry: HistoryEntry) {
    try {
      showSnapshot(await marketApi.getSnapshot(entry.analysisId));
    } catch (error) {
      console.error('Could not load saved market snapshot:', error);
      toast(apiErrorMessage(error) ?? (error instanceof Error ? error.message : 'Could not load that saved snapshot.'));
    }
  }

  async function deleteCategory(entry: HistoryEntry) {
    if (!window.confirm(`Delete the “${entry.description}” category and its saved market snapshot? This cannot be undone.`)) return;
    setDeletingCategoryId(entry.categoryId);
    try {
      await marketApi.deleteCategory(entry.categoryId);
      setHistory((current) => current.filter((item) => item.categoryId !== entry.categoryId));
      if (snapshot?.category.id === entry.categoryId) {
        setSnapshot(null);
        setSelectedCompetitorId(null);
        setAppCategory('');
      }
      toast('Category and saved snapshot deleted.');
    } catch (error) {
      console.error('Could not delete saved category:', error);
      toast(apiErrorMessage(error) ?? (error instanceof Error ? error.message : 'Could not delete this category. Please try again.'));
    } finally {
      setDeletingCategoryId(null);
    }
  }

  function removeGuestSnapshot(analysisId: string) {
    setGuestSnapshots((current) => current.filter((entry) => entry.analysis.id !== analysisId));
    if (snapshot?.analysis.id === analysisId) {
      setSnapshot(null);
      setSelectedCompetitorId(null);
      setAppCategory('');
    }
  }

  async function signOut() {
    await createSupabaseBrowserClient().auth.signOut();
    window.location.assign('/');
  }

  async function analyze() {
    const isSpecificAppAnalysis = inputMode === 'apps';
    const appNames = isSpecificAppAnalysis ? appsToAnalyze.map((name) => name.trim()) : [];
    const emptyAppIndex = appNames.findIndex((name) => !name);
    if (emptyAppIndex >= 0) {
      setValidatedApps(null);
      setAppValidationError(`Enter a name for app ${emptyAppIndex + 1} or remove the empty row.`);
      return;
    }

    const category = isSpecificAppAnalysis ? createSelectedAppsCategory(appNames) : appCategory.trim();
    if (!category) {
      toast('Enter an app category to find relevant apps.');
      return;
    }
    if (category.length > APP_CATEGORY_MAX_LENGTH) {
      toast(`Please keep the app category to ${APP_CATEGORY_MAX_LENGTH} characters or fewer.`);
      return;
    }
    if (selectedReviewStars.length === 0) {
      toast('Choose at least one review star rating.');
      return;
    }
    if (!authReady) {
      toast('Checking your sign-in status. Please try again in a moment.');
      return;
    }
    setLoading(true);
    setAnalysisProgress('findingApps');
    setAppValidationError('');
    if (isSpecificAppAnalysis) {
      setValidatedApps(null);
      setIsValidatingApps(true);
    }
    window.setTimeout(() => document.getElementById('results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
    let hasPartialStoreFailures = false;
    try {
      let appsForMetadata: SimilarAppResult[];
      if (isSpecificAppAnalysis) {
        const verifiedApps = await marketApi.validateApps(appNames);
        setValidatedApps(verifiedApps);
        appsForMetadata = createReviewInputsFromValidatedApps(verifiedApps);
        setIsValidatingApps(false);
      } else {
        appsForMetadata = (await marketApi.findAppsInCategory(category)).apps;
      }
      setAnalysisProgress('loadingMetadata');
      const appsWithMetadata = await marketApi.getAppMetadata(appsForMetadata);
      hasPartialStoreFailures = appsWithMetadata.some((app) => Object.keys(app.errors).length > 0);
      const ratedCompetitors = appsWithMetadata.flatMap((app) =>
        app.averageUserRating !== null && app.averageUserRating > 0 ? [app] : []
      );
      const reviewCandidates = isSpecificAppAnalysis ? appsWithMetadata : ratedCompetitors;
      if (reviewCandidates.length === 0) {
        if (hasPartialStoreFailures) throw new Error(INTERNAL_ERROR_MESSAGE);
        throw new Error('None of the apps in this category has a usable store rating, so there is not enough data to analyze.');
      }
      setAnalysisProgress('fetchingReviews');
      const appReviews = await marketApi.getReviews(reviewCandidates, selectedReviewStars);
      hasPartialStoreFailures ||= appReviews.some((app) => Object.keys(app.errors).length > 0);
      const reviewedCompetitors = appReviews.flatMap((app, appIndex) =>
        app.reviews.length > 0
          ? [{ app, metadata: reviewCandidates[appIndex] }]
          : []
      );
      if (reviewedCompetitors.length === 0) {
        if (hasPartialStoreFailures) throw new Error(INTERNAL_ERROR_MESSAGE);
        throw new Error(isSpecificAppAnalysis
          ? 'None of the selected apps returned eligible reviews. Try different apps or star ratings.'
          : 'No apps in this category returned eligible reviews. Try a different category.');
      }
      const appsWithReviews = reviewedCompetitors.map(({ metadata }) => metadata);
      const appReviewsWithData = reviewedCompetitors.map(({ app }) => app);
      setAnalysisProgress('generatingThemes');
      const clusteredThemes = await marketApi.clusterReviews(appReviewsWithData);
      const maxClustersPerApp = 12;
      const clustersByAppIndex = new Map(clusteredThemes.map((entry) => [entry.appIndex, entry]));
      const qualifiedApps = appsWithReviews.flatMap((app, appIndex) => {
        const themes = clustersByAppIndex.get(appIndex);
        if (!themes || themes.clusters.length === 0 || themes.clusters.length > maxClustersPerApp) return [];
        return [{ app, themes }];
      });
      if (qualifiedApps.length === 0) {
        throw new Error(isSpecificAppAnalysis
          ? 'The selected apps did not produce usable review themes. Try different apps or star ratings.'
          : 'No apps in this category produced usable review themes. Try a different category.');
      }
      const appsToSave = qualifiedApps.map(({ app }) => app);
      const reviewThemesByApp = qualifiedApps.map(({ themes }, appIndex) => ({ ...themes, appIndex }));
      const removedCompetitors = appsWithReviews.length - qualifiedApps.length;
      if (removedCompetitors > 0) {
        console.info(`[analysis] excluded ${removedCompetitors} app(s) without usable review themes`);
      }
      console.info('[combined review clusters by app]', reviewThemesByApp.map(({ appIndex, clusters }) => ({
        app: appsToSave[appIndex]?.name,
        themes: clusters.map(({ summary, mentions }) => ({ summary, mentions }))
      })));
      if (currentUser) {
        setAnalysisProgress('saving');
        const saved = await marketApi.createAnalysis({
          categoryId: !isSpecificAppAnalysis && snapshot && !snapshot.isTemporary && snapshot.category.description === category ? snapshot.category.id : undefined,
          appCategory: category,
          apps: appsToSave,
          reviewThemesByApp
        });
        await loadHistory();
        const savedSnapshot = await marketApi.getSnapshot(saved.analysisId);
        if (!savedSnapshot) throw new Error('The analysis was saved, but its snapshot could not be loaded.');
        showSnapshot(savedSnapshot);
      } else {
        const temporarySnapshot = createTemporarySnapshot(category, appsToSave, reviewThemesByApp);
        setGuestSnapshots((current) => [temporarySnapshot, ...current]);
        showSnapshot(temporarySnapshot);
      }
      if (!currentUser) {
        toast('Temporary snapshot ready. Sign up or log in to save it to your account.');
      }
    } catch (error) {
      console.error('Market analysis failed:', error);
      if (isSpecificAppAnalysis) {
        setAppValidationError(error instanceof MarketApiError && error.status >= 500
          ? INTERNAL_ERROR_MESSAGE
          : error instanceof Error ? error.message : INTERNAL_ERROR_MESSAGE);
      } else {
        toast(apiErrorMessage(error) ?? (error instanceof Error ? error.message : INTERNAL_ERROR_MESSAGE));
      }
    } finally {
      setIsValidatingApps(false);
      setLoading(false);
      setAnalysisProgress(null);
    }
  }

  function onCategoryKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') void analyze();
  }

  function toggleReviewStar(score: ReviewStarScore) {
    setSelectedReviewStars((current) => current.includes(score)
      ? current.filter((selectedScore) => selectedScore !== score)
      : [...current, score].sort());
  }

  async function exportSummary() {
    if (!snapshot) return;
    const lines = [
      'App Competition Analysis — Market Snapshot',
      'Illustrative sample data',
      '',
      isSelectedAppsSnapshot
        ? `Selected apps: ${snapshot.category.description.replace(/^Apps: /, '')}`
        : `App category: ${snapshot.category.description}`,
      '',
      'Apps in this category',
      ...snapshot.competitors.map((app, index) => `${index + 1}. ${app.name}${app.appSummary ? ` — ${app.appSummary}` : ''}${app.url ? ` — ${app.url}` : ''}`),
      '',
      'Common review themes',
      ...snapshot.competitors.flatMap((app) => [
        app.name,
        ...app.reviewThemes.combined.map((theme) => `• ${theme.name} (${formatMentions(theme.mentions)}) — ${theme.example}`),
        ''
      ])
    ];
    const blobUrl = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'app-competition-analysis-market-snapshot.txt';
    link.click();
    URL.revokeObjectURL(blobUrl);
    toast('Your market snapshot is ready to download.');
  }

  const visibleCompetitors = snapshot ? (showAll ? snapshot.competitors : snapshot.competitors.slice(0, 5)) : [];
  const selectedCompetitor = snapshot?.competitors.find((app) => app.id === selectedCompetitorId) ?? null;
  const currentThemes = selectedCompetitor?.reviewThemes.combined ?? [];
  const selectedThemeReviews = [...(selectedReviewTheme?.reviews ?? [])].sort((left, right) => {
    const leftDate = left.createdAt ? Date.parse(left.createdAt) : Number.NaN;
    const rightDate = right.createdAt ? Date.parse(right.createdAt) : Number.NaN;
    const leftTime = Number.isFinite(leftDate) ? leftDate : Number.NEGATIVE_INFINITY;
    const rightTime = Number.isFinite(rightDate) ? rightDate : Number.NEGATIVE_INFINITY;
    return rightTime - leftTime;
  });
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#home" aria-label="App Competition Analysis home" onClick={(event) => { event.preventDefault(); showHome(); }}>
          <span className="brand-mark"><span /><span /><span /><span /></span>
          <span>App Competition Analysis</span>
        </a>
        <button className={`nav-item ${page === 'home' ? 'active' : ''}`} onClick={showHome}><span className="nav-icon">⌂</span><span>Home</span></button>
        <button className={`nav-item ${page === 'explore' && !snapshot ? 'active' : ''}`} onClick={showExplore}><span className="nav-icon">⌕</span><span>Explore market</span><span className="nav-count">01</span></button>
        <div className="side-rule" />
        <div className="workspace-label">YOUR WORK</div>
        <div className="history-list">
          {importingGuestSnapshots && <div className="empty-history">Saving your temporary analyses to your account…</div>}
          {guestTransferError && <div className="empty-history">{guestTransferError}<button type="button" className="history-entry-open" onClick={() => void importGuestSnapshots()}>Try saving again</button></div>}
          {currentUser ? (historyError ? <div className="empty-history">{historyError}</div> : history.length ? history.map((entry) => (
            <div className={`history-entry ${snapshot?.category.id === entry.categoryId ? 'active' : ''}`} key={entry.analysisId}>
              <button type="button" className="history-entry-open" title={entry.description} aria-current={snapshot?.analysis.id === entry.analysisId ? 'page' : undefined} onClick={() => void openHistory(entry)}>
                <span className="history-entry-icon">⌕</span><span className="history-entry-text"><strong>{entry.description}</strong><small>{new Date(entry.createdAt).toLocaleDateString()}</small></span>
              </button>
              <button type="button" className="history-entry-delete" aria-label={`Delete category analysis ${entry.description}`} title="Delete analysis" disabled={loading || deletingCategoryId !== null} onClick={() => void deleteCategory(entry)}>
                {deletingCategoryId === entry.categoryId ? <span className="delete-pending" aria-hidden="true">…</span> : <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 4.5h10M6 4.5V3h4v1.5m2 0-.5 8h-7l-.5-8m3 2.5v3m2-3v3" /></svg>}
              </button>
            </div>
          )) : <div className="empty-history">No research yet. Explore an app category.</div>) : guestSnapshots.length ? guestSnapshots.map((entry) => (
            <div className={`history-entry ${snapshot?.analysis.id === entry.analysis.id ? 'active' : ''}`} key={entry.analysis.id}>
              <button type="button" className="history-entry-open" title={entry.category.description} aria-current={snapshot?.analysis.id === entry.analysis.id ? 'page' : undefined} onClick={() => showSnapshot(entry)}>
                <span className="history-entry-icon">⌕</span><span className="history-entry-text"><strong>{entry.category.description}</strong><small>{new Date(entry.analysis.createdAt).toLocaleDateString()} · Temporary</small></span>
              </button>
              <button type="button" className="history-entry-delete" aria-label={`Remove temporary analysis ${entry.category.description}`} title="Remove temporary analysis" onClick={() => removeGuestSnapshot(entry.analysis.id)}>×</button>
            </div>
          )) : <div className="empty-history">{historyError || <>Guest analyses stay here until you leave or reload.<a href="/login">Sign up / Log in to save</a></>}</div>}
        </div>
        <div className="sidebar-bottom">
          {currentUser ? <><div className="avatar">{currentUser.initials}</div><div className="profile"><strong>{currentUser.name}</strong><span>{currentUser.email}</span></div><button className="more-btn" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}>↪</button></> : <a className="sidebar-auth-cta" href="/login" onClick={(event) => { event.preventDefault(); beginSignIn(); }}>Sign up / Log in <span>↗</span></a>}
        </div>
      </aside>

      <main id="top" className="main-content">
        <header className="topbar"><div className="breadcrumb"><strong>{snapshot?.category.description ?? (page === 'home' ? 'Home' : 'Stage 1 · Explore the market')}</strong></div><div className="topbar-right">{currentUser ? <><span className="signed-in-label">{currentUser.email}</span><button className="signout-btn" onClick={() => void signOut()}>Sign out</button></> : <a className="signout-btn auth-nav-cta" href="/login" onClick={(event) => { event.preventDefault(); beginSignIn(); }}>Sign up / Log in</a>}</div></header>

        {page === 'home' ? <section className="home-view">
          <div className="home-eyebrow"><span className="eyebrow-line" /> A CLEARER VIEW OF YOUR COMPETITION</div>
          <div className="home-hero">
            <div className="home-copy"><h1>Build with a better<br /><em>read on the market.</em></h1><p>App Competition Analysis helps aspiring founders explore the apps in a market category and learn what their users love and dislike.</p><button className="home-cta" onClick={showExplore}>Explore a category <span>↗</span></button></div>
          <div className="home-visual" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit-center"><span className="brand-mark"><span /><span /><span /><span /></span></div><div className="orbit-node node-one">✳</div><div className="orbit-node node-two">⌕</div><div className="orbit-node node-three">◈</div><div className="orbit-caption">CATEGORY → INSIGHT → EVIDENCE</div></div>
          </div>
          <div className="home-lower"><span>YOUR MARKET, BETTER UNDERSTOOD</span></div>
        </section> : <div className="stage-one-view">
          <button className="back-home" onClick={showHome}>← All stages</button>
          <section className="intro">
            <div className="eyebrow"><span className="eyebrow-line" /> COMPETITIVE RESEARCH, WITHOUT THE SPREADSHEET</div>
            <h1>Explore apps and<br /><em>their reviews.</em></h1>
            <p className="intro-copy">Choose specific apps or describe a category to explore what users love and what they wish worked better.</p>
          </section>

          <section className="idea-card" aria-label="Choose apps or an app category">
            <fieldset className="input-mode-select" disabled={loading || isValidatingApps}>
              <legend>What would you like to analyze?</legend>
              <div className="input-mode-options">
                <label className={`input-mode-option ${inputMode === 'apps' ? 'selected' : ''}`}>
                  <input type="radio" name="input-mode" value="apps" checked={inputMode === 'apps'} onChange={() => setInputMode('apps')} />
                  <span><strong>Specific apps</strong><small>Enter up to 10 app names</small></span>
                </label>
                <label className={`input-mode-option ${inputMode === 'category' ? 'selected' : ''}`}>
                  <input type="radio" name="input-mode" value="category" checked={inputMode === 'category'} onChange={() => setInputMode('category')} />
                  <span><strong>App category</strong><small>Describe a market to explore</small></span>
                </label>
              </div>
            </fieldset>
            {inputMode === 'apps' ? <fieldset className="app-entry-section" disabled={loading || isValidatingApps}>
              <legend className="app-entry-heading"><span className="app-entry-title">Apps to analyze</span><span className="app-entry-count">{appsToAnalyze.length} of {MAX_APPS_TO_ANALYZE}</span></legend>
              <p className="app-entry-help">Add the apps whose review themes you want to explore.</p>
              <div className="app-entry-list">
                {appsToAnalyze.map((appName, index) => <div className="app-entry-row" key={index}>
                  <label className="sr-only" htmlFor={`app-name-${index}`}>App {index + 1} name</label>
                  <input id={`app-name-${index}`} type="text" maxLength={120} value={appName} placeholder={`App ${index + 1} name`} onChange={(event) => updateAppName(index, event.target.value)} />
                  {appsToAnalyze.length > 1 && <button type="button" className="app-entry-remove" aria-label={`Remove app ${index + 1}`} onClick={() => removeAppName(index)}>×</button>}
                  {validatedApps?.[index] && <div className="app-validation-links" role="status">
                    <span>Found in</span>
                    {validatedApps[index].appleStore && <a href={validatedApps[index].appleStore.url} target="_blank" rel="noopener noreferrer">App Store</a>}
                    {validatedApps[index].googlePlay && <a href={validatedApps[index].googlePlay.url} target="_blank" rel="noopener noreferrer">Google Play</a>}
                    {validatedApps[index].unavailableStores.length > 0 && <small>One store could not be checked.</small>}
                  </div>}
                </div>)}
              </div>
              <button type="button" className="app-entry-add" disabled={appsToAnalyze.length >= MAX_APPS_TO_ANALYZE} onClick={addAppName}>
                {appsToAnalyze.length >= MAX_APPS_TO_ANALYZE ? 'Maximum of 10 apps reached' : '+ Add another app'}
              </button>
              {appValidationError && <p className="app-validation-error" role="alert">{appValidationError}</p>}
            </fieldset> : <section className="description-section" aria-labelledby="description-heading">
              <div className="description-heading-row"><h2 className="form-section-title" id="description-heading">App category</h2></div>
              <p className="description-help">Describe the market you want to explore.</p>
              <label className="sr-only" htmlFor="category">Enter an app category</label>
              <textarea className="market-description" id="category" rows={2} maxLength={APP_CATEGORY_MAX_LENGTH} placeholder="Fitness, budgeting, language learning, travel…" value={appCategory} onChange={(event) => setAppCategory(event.target.value)} onKeyDown={onCategoryKeyDown} />
            </section>}
            <fieldset className="star-filter" disabled={loading || isValidatingApps}>
              <legend>Review star ratings <span>Choose one or more</span></legend>
              <div className="star-options">
                {REVIEW_STAR_SCORES.map((score) => <label className="star-option" key={score}>
                  <input type="checkbox" checked={selectedReviewStars.includes(score)} onChange={() => toggleReviewStar(score)} />
                  <span className="star-choice"><span aria-hidden="true">★</span> {score} {score === 1 ? 'star' : 'stars'}</span>
                </label>)}
              </div>
            </fieldset>
            <div className="form-footer">{inputMode === 'category' && <span className="char-count"><span>{charCount}</span> / {APP_CATEGORY_MAX_LENGTH}</span>}<div className="form-actions"><button className="analyze-btn" disabled={loading || isValidatingApps || (inputMode === 'category' && !authReady)} onClick={() => void analyze()}><span>{inputMode === 'apps' ? isValidatingApps ? 'Checking app stores…' : loading && analysisProgress ? analysisProgressLabels[analysisProgress] : 'Analyze these apps' : loading && analysisProgress ? analysisProgressLabels[analysisProgress] : !authReady ? 'Checking account…' : snapshot && snapshot.category.description === appCategory.trim() ? 'Re-analyze the market' : 'Analyze the market'}</span><span className="arrow">↗</span></button></div></div>
          </section>

          <div className="trust-note"><span className="lock">⌑</span> App listings, ratings, and recent reviews are fetched live. Review themes are grouped separately for each app.</div>

          {loading ? <section className="results analysis-loading" id="results" aria-live="polite" aria-busy="true">
            <div className="results-head"><div><div className="section-kicker"><span className="live-pulse" /> MARKET SNAPSHOT <span className="demo-pill">IN PROGRESS</span></div><h2>{inputMode === 'apps' ? 'Analyzing these apps' : 'Analyzing this category'}</h2><p className="results-sub">{analysisProgress === 'findingApps' && inputMode === 'apps' ? 'Checking app store listings…' : analysisProgress ? analysisProgressLabels[analysisProgress] : 'Preparing your market snapshot…'}</p></div></div>
            <div className="summary-strip"><div className="summary-item"><span className="summary-icon green">⌕</span><div><strong className="loading-value">—</strong><span>{inputMode === 'apps' ? 'apps analyzed' : 'apps in category'}</span></div></div><div className="summary-divider" /><div className="summary-item"><span className="summary-icon violet">▤</span><div><strong className="loading-value">—</strong><span>reviews scanned</span></div></div><div className="summary-divider" /><div className="summary-item"><span className="summary-icon amber">◎</span><div><strong className="loading-value">—</strong><span>review groups</span></div></div></div>
            <div className="analysis-grid">
              <section className="panel competitors-panel" aria-label={inputMode === 'apps' ? 'Selected apps being analyzed' : 'Apps in this category being found'}><div className="panel-heading"><div><span className="panel-index">01</span><h3>{inputMode === 'apps' ? 'Selected apps' : 'Apps in this category'}</h3></div><span className="panel-meta">IN PROGRESS</span></div><div className="loading-panel-content"><span className="loading-status"><span className="loading-spinner" />{analysisProgress === 'findingApps' ? inputMode === 'apps' ? 'Checking app store listings…' : 'Finding apps in this category…' : analysisProgress === 'loadingMetadata' ? 'Loading app details…' : 'Preparing app listings…'}</span><div className="loading-lines" aria-hidden="true"><i /><i /><i /></div></div></section>
              <section className="panel themes-panel" aria-label="Review themes being generated"><div className="panel-heading"><div><span className="panel-index">02</span><h3>Review themes</h3></div><span className="panel-meta">UP TO 12 COMBINED THEMES</span></div><div className="loading-panel-content"><span className="loading-status"><span className="loading-spinner" />{analysisProgress === 'generatingThemes' ? 'Clustering eligible reviews into themes…' : analysisProgress === 'saving' ? 'Saving review themes…' : 'Collecting recent reviews…'}</span><div className="loading-lines theme-loading-lines" aria-hidden="true"><i /><i /><i /></div></div></section>
            </div>
          </section> : snapshot ? <section className="results" id="results" aria-live="polite">
            <div className="results-head"><div><div className="section-kicker"><span className="live-pulse" /> MARKET SNAPSHOT <span className="demo-pill">{snapshot.isTemporary ? 'TEMPORARY · NOT SAVED' : snapshot.isDemo ? 'ILLUSTRATIVE DATA' : 'LIVE APP LISTINGS'}</span></div><h2>{snapshot.category.description}</h2><p className="results-sub">{snapshot.isTemporary ? 'This snapshot is temporary until you sign up or log in. We’ll save it to your account after you authenticate.' : isSelectedAppsSnapshot ? 'Review themes from the apps you selected.' : 'A look at the leading apps in this category and the themes in their recent reviews.'}</p></div><button className="export-btn" onClick={() => void exportSummary()}>↓ <span>Export summary</span></button></div>
            <div className="summary-strip"><div className="summary-item"><span className="summary-icon green">⌕</span><div><strong>{snapshot.summary.similarAppCount}</strong><span>{isSelectedAppsSnapshot ? 'apps analyzed' : 'apps in category'}</span></div></div><div className="summary-divider" /><div className="summary-item"><span className="summary-icon violet">▤</span><div><strong>{snapshot.summary.reviewCountLabel}</strong><span>reviews scanned</span></div></div><div className="summary-divider" /><div className="summary-item"><span className="summary-icon amber">◎</span><div><strong>{snapshot.summary.sentimentGroupCount}</strong><span>review groups</span></div></div></div>
            <div className="analysis-grid">
              <section className="panel competitors-panel"><div className="panel-heading"><div><span className="panel-index">01</span><h3>{isSelectedAppsSnapshot ? 'Selected apps' : 'Apps in this category'}</h3></div><span className="panel-meta">{snapshot.summary.similarAppCount} APPS · SELECT AN APP</span></div><div className="competitor-list">{visibleCompetitors.map((app) => <div className={`competitor-row ${selectedCompetitorId === app.id ? 'selected' : ''}`} key={app.id}>{app.url ? <a className="competitor-name-link" href={app.url} target="_blank" rel="noopener noreferrer">{app.name}</a> : <strong className="competitor-name">{app.name}</strong>}<button type="button" className="competitor-select" aria-label={`Show review themes for ${app.name}`} aria-pressed={selectedCompetitorId === app.id} onClick={() => setSelectedCompetitorId(app.id)}><div className="app-info">{app.appSummary && <span>{app.appSummary}</span>}</div>{app.rating !== null && Number.isFinite(Number(app.rating)) && <span className="app-rating"><span className="star">★</span> {Number(app.rating).toFixed(1)}</span>}</button></div>)}</div><button className="view-all" onClick={() => setShowAll((value) => !value)}>{showAll ? 'Show fewer apps' : 'View all apps'} <span>{showAll ? '↑' : '→'}</span></button></section>
            <section className="panel themes-panel"><div className="panel-heading"><div><span className="panel-index">02</span><h3>{selectedCompetitor ? `What ${selectedCompetitor.name} reviewers say` : 'What reviewers say'}</h3></div><span className="panel-meta">COMBINED REVIEWS</span></div><div className="theme-list">{currentThemes.length ? currentThemes.map((theme) => <div className="theme-row" key={theme.id}><div className="theme-line"><strong className="theme-name">{theme.name}</strong><button type="button" className="theme-count" aria-label={`View reviews for ${theme.name}, ${formatMentions(theme.mentions)}`} onClick={() => setSelectedReviewTheme(theme)}>{formatMentions(theme.mentions)}</button></div><div className="theme-examples">{displayReviewText(theme.example)}</div></div>) : <p className="theme-examples">{snapshot?.hasUnassignedReviewThemes ? 'This older snapshot has review themes combined across apps. Re-analyze it to generate themes for each app.' : selectedCompetitor ? `No combined review themes are saved for ${selectedCompetitor.name} in this snapshot.` : 'Select an app to see its review themes.'}</p>}</div></section>
            </div>
          </section> : <section className="initial-state"><span className="initial-star">✳</span><div><strong>A little curiosity goes a long way.</strong><p>Choose specific apps or a category to see what their users say.</p></div><span className="initial-arrow">↗</span></section>}
          <footer className="page-footer"><span>APP COMPETITION ANALYSIS <span className="footer-dot">·</span> EXPLORE THE MARKET</span></footer>
        </div>}
      </main>

      {selectedReviewTheme && <div className="review-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setSelectedReviewTheme(null); }}>
        <section className="review-dialog" role="dialog" aria-modal="true" aria-labelledby="review-dialog-title" onKeyDown={(event) => { if (event.key === 'Escape') setSelectedReviewTheme(null); }} tabIndex={-1}>
          <header className="review-dialog-header"><div><span className="review-dialog-kicker">{selectedCompetitor?.name ?? 'Competitor'} · Combined reviews</span><h2 id="review-dialog-title">{selectedReviewTheme.name}</h2><p>{selectedThemeReviews.length ? `Showing ${selectedThemeReviews.length} of ${selectedReviewTheme.mentions} ${selectedReviewTheme.mentions === 1 ? 'review' : 'reviews'} in this cluster.` : `${formatMentions(selectedReviewTheme.mentions)} in this cluster.`}</p></div><button type="button" className="review-dialog-close" aria-label="Close reviews" autoFocus onClick={() => setSelectedReviewTheme(null)}>×</button></header>
          {selectedThemeReviews.length ? <div className="review-table-wrap"><table className="review-table"><thead><tr><th scope="col">Rating</th><th scope="col">Review</th><th scope="col">Date</th><th scope="col">Store</th></tr></thead><tbody>{selectedThemeReviews.slice(0, 100).map((review) => <tr key={`${review.store}:${review.id}`}><td className="review-rating">★ {review.score}</td><td className="review-body">{review.title && <strong>{review.title}</strong>}<p>{review.text}</p></td><td>{review.createdAt && Number.isFinite(Date.parse(review.createdAt)) ? new Date(review.createdAt).toLocaleDateString() : '—'}</td><td>{review.store === 'appleStore' ? 'App Store' : 'Google Play'}</td></tr>)}</tbody></table></div> : <p className="review-dialog-empty">Individual review details aren’t available for this saved snapshot. Re-analyze the market to collect them.</p>}
        </section>
      </div>}

      <div className={`toast ${toastMessage ? 'show' : ''}`} role="status">{toastMessage}</div>
    </div>
  );
}
