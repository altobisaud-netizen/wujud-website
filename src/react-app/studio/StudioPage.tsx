import { SignIn, useAuth } from "@clerk/clerk-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readOperationalFlags } from "../wellness/operational/flags";
import { isWellnessClerkConfigured } from "../wellness/operational/wellnessClerkConfig";
import { useWellnessSessionToken } from "../wellness/operational/useWellnessSessionToken";
import {
  activeStatus, apiOrigin, fetchStudioMedia, studioRequest,
  validProjectId, validYoutubeUrl, type StudioResult,
} from "./api";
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
    ? Math.round(clip.editorialScore * 10) / 10 : null;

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

function ClipExample() {
  return <figure className="ws-example" aria-labelledby="ws-example-caption">
    <div className="ws-example-stage">
      <div className="ws-example-back" aria-hidden="true"><span>YOUR VIDEO</span><div className="ws-waveform">{Array.from({ length: 15 }, (_, i) => <i key={i} />)}</div></div>
      <div className="ws-example-clip">
        <div className="ws-example-topline"><span>CLIP PREVIEW</span><span>9:16</span></div>
        <div className="ws-portrait-art" aria-hidden="true"><div /><i /><b /></div>
        <div className="ws-example-caption"><span>Your best moment.</span><strong>A whole new audience.</strong></div>
        <div className="ws-example-timeline" aria-hidden="true"><span /></div>
      </div>
      <div className="ws-example-rating">
        <span className="ws-kicker">VIRAL RATING</span>
        <div className="ws-rating-placeholder" aria-hidden="true">—</div>
        <strong>Your clip’s potential,<br />at a glance.</strong>
        <p>Your rating appears after analysis.</p>
      </div>
    </div>
    <figcaption id="ws-example-caption">Example layout · Your video and rating appear after processing.</figcaption>
  </figure>;
}

export default function StudioPage() {
  const configured = readOperationalFlags().authEnabled && isWellnessClerkConfigured() && Boolean(apiOrigin());
  useEffect(() => {
    const prev = document.title;
    document.title = "WUJUD Studio — Turn your video into clips with viral potential";
    return () => { document.title = prev; };
  }, []);

  return <div className="ws-root" lang="en" dir="ltr">
    <a className="ws-skip" href="#ws-content" onClick={e => { e.preventDefault(); goToSection("ws-content"); }}>Skip to content</a>
    <header className="ws-header">
      <a className="ws-brand" href="/" aria-label="Wujud home"><img className="ws-brand-mark" src="/assets/wujud-icon.png" alt="" width="30" height="30" />WUJUD<span>.ai</span></a>
      <nav aria-label="Studio navigation">
        <button type="button" className="ws-text-button" onClick={() => goToSection("ws-how")}>How it works</button>
        <button type="button" className="ws-text-button" onClick={() => goToSection("ws-rating")}>Viral rating</button>
      </nav>
      <button type="button" className="ws-header-cta" onClick={() => goToSection("ws-create")}>Create clips</button>
    </header>
    <main id="ws-content" tabIndex={-1}>
      <section className="ws-hero" aria-labelledby="ws-title">
        <div className="ws-hero-copy">
          <p className="ws-kicker">MORE POTENTIAL IN EVERY VIDEO</p>
          <h1 id="ws-title">Your link or video.<br /><em>Clips with<br />viral potential.</em></h1>
          <p className="ws-intro">We help turn your content into short clips built to catch attention. Find your strongest moments, review their viral rating, and choose what to share.</p>
          <div className="ws-hero-actions">
            <button type="button" onClick={() => goToSection("ws-create")}>Create my clips</button>
            <button type="button" className="ws-secondary" onClick={() => goToSection("ws-rating")}>Explore the viral rating</button>
          </div>
          <p className="ws-hero-note">Start with a YouTube link · Video uploads coming soon</p>
        </div>
        <ClipExample />
      </section>

      <section id="ws-create" className="ws-create" tabIndex={-1} aria-labelledby="ws-create-title">
        <div className="ws-create-heading"><div><p className="ws-kicker">START WITH YOUR CONTENT</p><h2 id="ws-create-title">Find the clip worth sharing.</h2></div><span className="ws-pilot-label">Private pilot</span></div>
        {configured ? <StudioSession /> : <div className="ws-offline">
          <label htmlFor="ws-unavailable-url">Your YouTube video link</label>
          <div className="ws-input-row"><input id="ws-unavailable-url" type="url" placeholder="Paste your YouTube link" disabled aria-describedby="ws-unavailable-note" /><button type="button" disabled>Create clips</button></div>
          <p id="ws-unavailable-note" role="status">Automatic clip creation isn’t connected here yet. You can explore how clips and ratings work below.</p>
        </div>}
        <p className="ws-helper ws-pilot-note">The pilot creates one private clip from an approved original. You review it before sharing.</p>
      </section>

      <section id="ws-how" className="ws-section" tabIndex={-1} aria-labelledby="ws-how-title">
        <p className="ws-kicker">FROM LONG VIDEO TO SHORT CLIP</p>
        <h2 id="ws-how-title">Bring the content.<br />Find its strongest moment.</h2>
        <div className="ws-steps">
          <article><span className="ws-step-icon" aria-hidden="true">↗</span><h3>Add your video</h3><p>Start with a YouTube link to content you own or have permission to use.</p></article>
          <article><span className="ws-step-icon" aria-hidden="true">✦</span><h3>Discover your clip</h3><p>Wujud looks for a strong moment and shapes it into a short clip for you to review.</p></article>
          <article><span className="ws-step-icon" aria-hidden="true">▥</span><h3>Check its viral rating</h3><p>Use the creative quality estimate to decide what to refine and what to share.</p></article>
        </div>
      </section>

      <section id="ws-rating" className="ws-rating-section" tabIndex={-1} aria-labelledby="ws-rating-title">
        <div className="ws-rating-art" aria-hidden="true"><div className="ws-rating-ring"><span>Viral<br /><strong>rating</strong></span></div><span className="ws-rating-tag">CREATIVE POTENTIAL</span></div>
        <div><p className="ws-kicker">UNDERSTAND THE POTENTIAL</p><h2 id="ws-rating-title">A rating that helps<br />you choose your next clip.</h2>
          <p className="ws-section-intro">Your viral rating puts the clip’s creative quality in view, so you have a clearer starting point for review.</p>
          <ul className="ws-rating-points"><li><strong>See the actual score.</strong> It appears when the engine has analyzed your clip.</li><li><strong>Make your own call.</strong> Watch the full clip, review its quality, and decide what fits your audience.</li><li><strong>Keep the context.</strong> The rating is an editorial estimate. Audience, platform and timing still shape how a clip performs.</li></ul>
          <p className="ws-rating-footnote">We aim to give your clips viral potential. No rating can guarantee views or virality.</p>
        </div>
      </section>

      <section className="ws-section ws-faq" aria-labelledby="ws-faq-title">
        <div><p className="ws-kicker">A LITTLE MORE CLARITY</p><h2 id="ws-faq-title">Before you<br />create a clip.</h2></div>
        <div className="ws-faq-list">
          <details><summary>Will my clips go viral?</summary><p>That is what we help you work toward. Wujud aims to find strong moments and turn them into shareable clips, but no tool can promise that a video will go viral. The rating helps you assess creative potential.</p></details>
          <details><summary>What does the viral rating measure?</summary><p>It displays the editorial score returned by the clip engine. This is an estimate of the clip’s creative quality, not a percentage chance of going viral or a prediction of views. A rating is shown only after analysis.</p></details>
          <details><summary>Can I paste a link or upload a video?</summary><p>The current pilot starts with a YouTube link and needs an authorized original already registered with the service. Direct video uploads are coming soon. Pasting a link alone does not download or process the video.</p></details>
          <details><summary>Does Wujud publish the clip for me?</summary><p>Your clip stays private. You review it, download the finished video when it is available, and choose where to share it.</p></details>
        </div>
      </section>

      <section className="ws-closing" aria-labelledby="ws-closing-title"><p className="ws-kicker">START WITH WHAT YOU HAVE</p><h2 id="ws-closing-title">Your next great clip<br />could already be in your video.</h2><button type="button" onClick={() => goToSection("ws-create")}>Find my next clip</button></section>
    </main>
    <footer className="ws-footer"><a href="/">WUJUD.ai</a><p>Your content. More possibilities.</p><span>Studio · Private pilot</span></footer>
  </div>;
}
