import { SignIn, useAuth } from "@clerk/clerk-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readOperationalFlags } from "../wellness/operational/flags";
import { isWellnessClerkConfigured } from "../wellness/operational/wellnessClerkConfig";
import { useWellnessSessionToken } from "../wellness/operational/useWellnessSessionToken";
import {
  activeStatus, apiOrigin, fetchStudioMedia, studioRequest,
  validProjectId, validYoutubeUrl, type StudioResult,
} from "./api";
import { creatorSpotlights } from "./creatorSpotlight";
import "./studio.css";

const messages: Record<string, string> = {
  SOURCE_VERIFIED: "Your source is verified. Ready to find your strongest clip.",
  READY_TO_START: "Your video is ready. Let’s find the moment worth sharing.",
  SOURCE_REQUIRED: "We need an authorized original registered for this link before we can create a clip. Video uploads are not available in this pilot yet.",
  ANALYSIS_QUEUED: "Your video is in the analysis queue.",
  ANALYZING: "Finding the strongest moments in your video…",
  RENDERING: "Shaping the selected moment into your clip…",
  PRIVATE_DRAFT: "Your private draft is ready to review.",
  PRIVATE_REVIEWED: "Your reviewed clip is ready.",
  ENGINE_OFFLINE: "Automatic clip creation isn’t connected here yet.",
  ENGINE_OR_SOURCE_UNAVAILABLE: "We couldn’t reach your video or the clip service. Please try again.",
  AUTH_REQUIRED: "Sign in again to continue.",
  FORBIDDEN: "Clip creation is currently open to invited Wujud accounts.",
  RATE_LIMITED: "You’ve reached the current request limit. Please try again later.",
  QA_BLOCKED: "No clip passed the quality checks for this video.",
  NO_SUITABLE_CLIP: "We couldn’t find a suitable clip in this video.",
  FAILED: "We couldn’t finish your clip. Please try again.",
  RECORD_UNAVAILABLE: "The clip’s review information is unavailable.",
  INVALID_YOUTUBE_URL: "Enter a valid YouTube video link.",
  CONFIRMATION_REQUIRED: "Confirm that you have permission to use this video.",
  NOT_FOUND: "This project is unavailable.",
  MEDIA_UNAVAILABLE: "The video file is not available yet.",
};

function goToSection(id: string) {
  const target = document.getElementById(id);
  target?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "start",
  });
  target?.focus({ preventScroll: true });
}

function StudioSession() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  if (!isLoaded) return <p role="status">Loading your Wujud account…</p>;
  if (!isSignedIn || !userId) {
    return <div className="ws-auth">
      <h3>Sign in to create your clips</h3>
      <p>Continue with your existing Wujud account.</p>
      <SignIn routing="hash" forceRedirectUrl="/studio" />
    </div>;
  }
  return <StudioWorkspace key={userId} />;
}

function StudioWorkspace() {
  const getToken = useWellnessSessionToken();
  const [url, setUrl] = useState("");
  const [rights, setRights] = useState(false);
  const [result, setResult] = useState<StudioResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [media, setMedia] = useState("");
  const [mediaError, setMediaError] = useState("");
  const operation = useRef<AbortController | null>(null);
  const mediaRef = useRef("");
  const projectId = result?.project?.id;
  const status = result?.status ?? "";

  useEffect(() => () => {
    operation.current?.abort();
    if (mediaRef.current) URL.revokeObjectURL(mediaRef.current);
  }, []);

  useEffect(() => {
    if (!validProjectId(projectId) || !activeStatus(status)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const token = await getToken();
        if (!token) {
          if (!controller.signal.aborted) setResult({ status: "AUTH_REQUIRED" });
          return;
        }
        const next = await studioRequest(token, "/api/v1/studio/projects/" + projectId, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setResult(next);
        if (activeStatus(next.status)) timer = setTimeout(() => void poll(), 6000);
      } catch {
        if (!controller.signal.aborted) setResult({ status: "ENGINE_OR_SOURCE_UNAVAILABLE" });
      }
    }
    timer = setTimeout(() => void poll(), 6000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [projectId, status, getToken]);

  function clearMedia() {
    if (mediaRef.current) URL.revokeObjectURL(mediaRef.current);
    mediaRef.current = "";
    setMedia("");
    setMediaError("");
  }

  function changeSource(value: string) {
    // A verified result belongs to the previous input, so it cannot be reused.
    setUrl(value);
    setResult(null);
    setRights(false);
    clearMedia();
  }

  async function run(kind: "create" | "start") {
    if (busy) return;
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    clearMedia();
    try {
      const token = await getToken();
      if (!token) { setResult({ status: "AUTH_REQUIRED" }); return; }
      const next = kind === "create"
        ? await studioRequest(token, "/api/v1/studio/projects", { url, rightsConfirmed: rights }, controller.signal)
        : validProjectId(projectId)
          ? await studioRequest(token, "/api/v1/studio/projects/" + projectId + "/start", { rightsConfirmed: true, acknowledgeCompute: true }, controller.signal)
          : { status: "NOT_FOUND" };
      if (!controller.signal.aborted) setResult(next);
    } catch {
      if (!controller.signal.aborted) setResult({ status: "ENGINE_OR_SOURCE_UNAVAILABLE" });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!validYoutubeUrl(url)) { setResult({ status: "INVALID_YOUTUBE_URL" }); return; }
    if (!rights) { setResult({ status: "CONFIRMATION_REQUIRED" }); return; }
    void run("create");
  }

  async function preview() {
    if (!validProjectId(projectId) || busy) return;
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    clearMedia();
    try {
      const token = await getToken();
      if (!token) throw Error("Sign in required");
      const blob = await fetchStudioMedia(token, projectId, controller.signal);
      if (controller.signal.aborted) return;
      const local = URL.createObjectURL(blob);
      mediaRef.current = local;
      setMedia(local);
    } catch {
      if (!controller.signal.aborted) setMediaError("We couldn’t load this clip. Please try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const clip = (status === "PRIVATE_DRAFT" || status === "PRIVATE_REVIEWED") ? result?.clips?.[0] : undefined;
  const score = clip && typeof clip.editorialScore === "number" && Number.isFinite(clip.editorialScore) && clip.editorialScore >= 0
    ? Number(clip.editorialScore.toFixed(1)) : null;

  return <>
    <form className="ws-form" onSubmit={submit} aria-busy={busy}>
      <label htmlFor="ws-url">Paste your YouTube video link</label>
      <div className="ws-input-row">
        <input id="ws-url" type="url" value={url} onChange={e => changeSource(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=…" required disabled={busy || activeStatus(status)}
          aria-describedby={status === "INVALID_YOUTUBE_URL" ? "ws-source-note ws-status-message" : "ws-source-note"}
          aria-invalid={status === "INVALID_YOUTUBE_URL"} />
        <button type="submit" disabled={busy || activeStatus(status)}>{busy ? "Connecting…" : "Check my video"}</button>
      </div>
      <p id="ws-source-note" className="ws-helper">Use a video you own or have permission to repurpose. This pilot works from registered originals.</p>
      <label className="ws-rights">
        <input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)} disabled={busy || activeStatus(status)}
          aria-describedby={status === "CONFIRMATION_REQUIRED" ? "ws-status-message" : undefined}
          aria-invalid={status === "CONFIRMATION_REQUIRED"} />
        I own this video or have permission to use it.
      </label>
    </form>
    {result && <section className="ws-result" aria-live="polite" aria-atomic="false">
      <p id="ws-status-message" className="ws-result-status" role="status">{messages[status] ?? "Your clip status is unavailable. Please try again."}</p>
      {result.title && <p>{result.title}</p>}
      {validProjectId(projectId) && ["SOURCE_VERIFIED", "READY_TO_START"].includes(status) && <>
        <p className="ws-helper">Create one private clip from this video. Starting uses creative processing resources.</p>
        <button type="button" disabled={busy || !rights} onClick={() => void run("start")}>Create my clip</button>
      </>}
      {clip && validProjectId(projectId) && <article className="ws-clip">
        <div className="ws-clip-heading">
          <div><p className="ws-kicker">YOUR CLIP</p><h3>{clip.title}</h3><p>{Math.round(clip.durationMs / 1000)} seconds · {status === "PRIVATE_REVIEWED" ? "Reviewed" : "Awaiting review"}</p></div>
          <div className="ws-live-rating" aria-label={score === null ? "Viral rating unavailable" : `Viral rating: ${score}, engine editorial score`}>
            <span>Viral rating</span><strong>{score ?? "—"}</strong><span>{score === null ? "Unavailable" : "Engine editorial score"}</span>
          </div>
        </div>
        <p className="ws-helper">The rating is the engine’s editorial score, an estimate of creative quality. It does not predict views or guarantee a viral result.</p>
        {clip.suggestedCaption && <p className="ws-caption">{clip.suggestedCaption}</p>}
        <button type="button" onClick={() => void preview()} disabled={busy}>{busy ? "Loading your clip…" : "Preview my clip"}</button>
        {media && <><video controls playsInline src={media} aria-label={`Preview of ${clip.title}`} /><a className="ws-download" href={media} download="wujud-clip.mp4">Download MP4</a></>}
        {mediaError && <p role="alert">{mediaError}</p>}
      </article>}
    </section>}
  </>;
}

const checkDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function ReachStat({ value, label }: { value: string; label: string }) {
  return <div className="ws-reach-stat">
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>;
}

function CreatorImage({ name, src }: { name: string; src: string }) {
  const [unavailable, setUnavailable] = useState(false);
  return <div className="ws-video-art">
    {unavailable
      ? <span className="ws-image-fallback" aria-hidden="true">{name}</span>
      : <img src={src} alt="" width="640" height="360" decoding="async"
          referrerPolicy="no-referrer" onError={() => setUnavailable(true)} />}
    <span className="ws-youtube-mark" aria-hidden="true">YouTube</span>
    <span className="ws-open-video" aria-hidden="true">Watch video</span>
  </div>;
}

function CreatorSpotlight() {
  const [selected, setSelected] = useState(0);
  const featured = creatorSpotlights[selected];
  if (!featured) return null;
  return <section id="ws-creators" className="ws-creators" tabIndex={-1} aria-labelledby="ws-creators-title">
    <div className="ws-spotlight-heading">
      <h2 id="ws-creators-title">Creator spotlight</h2>
      <span>Independent picks from YouTube</span>
    </div>
    <div className="ws-creator-switcher" role="group" aria-label="Choose a creator video">
      {creatorSpotlights.map((item, index) =>
        <button key={item.url} type="button" aria-pressed={selected === index}
          aria-controls="ws-featured-video" onClick={() => setSelected(index)}>
          {item.name}
        </button>
      )}
    </div>
    <article id="ws-featured-video" className="ws-featured-video" aria-labelledby="ws-video-title" aria-live="polite" aria-atomic="true">
      <a className="ws-original-video" href={featured.url} target="_blank" rel="noopener noreferrer"
        aria-label={`Watch ${featured.title} by ${featured.name} on YouTube (opens in a new tab)`}>
        <CreatorImage key={featured.url} name={featured.name} src={featured.thumbnail} />
        <div className="ws-video-credit">
          <span>{featured.name} <span aria-hidden="true">·</span> {featured.category}</span>
          <h3 id="ws-video-title">{featured.title}</h3>
        </div>
      </a>
      <dl className="ws-reach">
        <ReachStat value={featured.viewsLabel} label="YouTube views" />
        <ReachStat value={featured.likesLabel} label="YouTube likes" />
      </dl>
      {featured.takeaway && <p className="ws-takeaway"><strong>The hook</strong> {featured.takeaway}</p>}
      <p className="ws-stat-source">Public YouTube milestones for this original · checked <time dateTime={featured.asOf}>{checkDate.format(new Date(featured.asOf))}</time></p>
    </article>
  </section>;
}

export default function StudioPage() {
  const configured = readOperationalFlags().authEnabled && isWellnessClerkConfigured() && Boolean(apiOrigin());
  useEffect(() => {
    const prev = document.title;
    document.title = "WUJUD Studio — We make viral clips from your videos";
    return () => { document.title = prev; };
  }, []);

  return <div className="ws-root" lang="en" dir="ltr">
    <a className="ws-skip" href="#ws-content" onClick={e => { e.preventDefault(); goToSection("ws-content"); }}>Skip to content</a>
    <header className="ws-header">
      <a className="ws-brand" href="/" aria-label="Wujud home"><img className="ws-brand-mark" src="/assets/wujud-icon.png" alt="" width="30" height="30" />WUJUD<span>.ai</span></a>
      <nav aria-label="Studio navigation">
        <button type="button" className="ws-text-button" onClick={() => goToSection("ws-creators")}>Creators</button>
        <button type="button" className="ws-text-button" onClick={() => goToSection("ws-how")}>How it works</button>
        <button type="button" className="ws-text-button" onClick={() => goToSection("ws-rating")}>Viral rating</button>
      </nav>
      <button type="button" className="ws-header-cta" onClick={() => goToSection("ws-create")}>Create clips</button>
    </header>
    <main id="ws-content" tabIndex={-1}>
      <section className="ws-hero" aria-labelledby="ws-title">
        <div className="ws-hero-copy">
          <h1 id="ws-title">We make <em>viral clips</em> from your videos.</h1>
          <p className="ws-intro">Give us your YouTube link. We find the moments in your video that people will want to share, cut them into short clips, and give each one a viral rating.</p>
          <div className="ws-hero-actions">
            <button type="button" onClick={() => goToSection("ws-create")}>Make my clips</button>
            <button type="button" className="ws-secondary" onClick={() => goToSection("ws-rating")}>How the rating works</button>
          </div>
        </div>
        <CreatorSpotlight />
      </section>

      <section id="ws-create" className="ws-create" tabIndex={-1} aria-labelledby="ws-create-title">
        <div className="ws-create-heading"><h2 id="ws-create-title">Start with your video.</h2></div>
        {configured ? <StudioSession /> : <div className="ws-offline">
          <p role="status">Automatic clip creation is currently unavailable.</p>
          <button type="button" className="ws-secondary" onClick={() => goToSection("ws-creators")}>Explore the creator videos</button>
        </div>}
        {configured && <p className="ws-helper ws-pilot-note">Pilot access supports one private clip per registered original. You choose when to share it.</p>}
      </section>

      <section id="ws-how" className="ws-section" tabIndex={-1} aria-labelledby="ws-how-title">
        <h2 id="ws-how-title">From one video to your next short.</h2>
        <div className="ws-steps">
          <article><h3>Paste your link</h3><p>Choose a video you own or have permission to use.</p></article>
          <article><h3>Find the moment</h3><p>Wujud looks for a question, reveal or story that works as a clip on its own.</p></article>
          <article><h3>Review your cut</h3><p>Check the viral rating, preview the actual clip and download your favorite cut.</p></article>
        </div>
      </section>

      <section id="ws-rating" className="ws-rating-section" tabIndex={-1} aria-labelledby="ws-rating-title">
        <div className="ws-rating-art" aria-hidden="true">
          <div className="ws-rating-ring"><span>Viral<strong>rating</strong></span></div>
        </div>
        <div>
          <h2 id="ws-rating-title">Which clip would you post?</h2>
          <p className="ws-section-intro">The viral rating is an editorial score for your finished clip. Watch the preview with the score in mind. Does the opening grab you? Would you send the ending to a friend?</p>
          <p className="ws-rating-footnote">The score appears after analysis. Your audience, the platform and when you post all shape the reach a clip can earn.</p>
        </div>
      </section>

      <section className="ws-section ws-faq" aria-labelledby="ws-faq-title">
        <div><h2 id="ws-faq-title">About your clips</h2></div>
        <div className="ws-faq-list">
          <details><summary>Will my clips go viral?</summary><p>That is what we help you work toward. Wujud aims to find strong moments and turn them into shareable clips, but no tool can promise that a video will go viral. The rating helps you assess creative potential.</p></details>
          <details><summary>What does the viral rating measure?</summary><p>It displays the editorial score returned by the clip engine. This is an estimate of the clip’s creative quality, not a percentage chance of going viral or a prediction of views. A rating is shown only after analysis.</p></details>
          <details><summary>Can I paste a link or upload a video?</summary><p>The current pilot starts with a YouTube link and needs an authorized original already registered with the service. Direct video uploads are coming soon. Pasting a link alone does not download or process the video.</p></details>
          <details><summary>Does Wujud publish the clip for me?</summary><p>Your clip stays private. You review it, download the finished video when it is available, and choose where to share it.</p></details>
        </div>
      </section>

      <section className="ws-closing" aria-labelledby="ws-closing-title">
        <h2 id="ws-closing-title">Which video should we cut first?</h2>
        <button type="button" onClick={() => goToSection("ws-create")}>Make my clips</button>
      </section>
    </main>
    <footer className="ws-footer"><a href="/">WUJUD.ai</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></footer>
  </div>;
}
