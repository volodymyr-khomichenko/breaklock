import { useEffect, useState } from "react";
import { readDemoStorage, writeDemoStorage } from "@/lib/demo-timer";
import breakCss from "../../extension/break.css?inline";
import { formatBreak, progressPercent, unlockLabel, type BreakSet } from "../../extension/break-sets.js";
import { AUTHOR_CONTACT_URL, REVIEW_URL } from "../../extension/reviews.js";

const feedbackKey = "breaklock-demo-feedback-hidden";

export function BreakScreen({
  set,
  endsAt,
  breakMinutes,
  now,
  demo,
  review,
  feedbackHidden,
  onFeedbackChange,
}: {
  set: BreakSet | null;
  endsAt: number;
  breakMinutes: number;
  now: number;
  demo: boolean;
  review: string | null;
  feedbackHidden?: boolean;
  onFeedbackChange?: (hidden: boolean) => void;
}) {
  const [demoHidden, setDemoHidden] = useState(() => readDemoStorage<boolean>(feedbackKey, false) === true);
  const hidden = feedbackHidden ?? demoHidden;
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === feedbackKey) setDemoHidden(readDemoStorage<boolean>(feedbackKey, false) === true);
    };
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, []);

  function toggleFeedback() {
    if (onFeedbackChange) onFeedbackChange(!hidden);
    else {
      writeDemoStorage(feedbackKey, !hidden);
      setDemoHidden(!hidden);
    }
  }

  const pct = Math.round(progressPercent(breakMinutes, endsAt, now));
  return (
    <>
      <style>{breakCss}</style>
      <div className="screen">
        <header>
          <strong className="brand">
            <img className="mark" src="/brand/logo-mark.svg" alt="" />
            Breaklock
          </strong>
          <span className="status">BREAK IN PROGRESS</span>
        </header>
        <main>
          <section className="timer">
            <div className="eyebrow">TIME TO RECHARGE</div>
            <div className="countdown" role="timer">
              {formatBreak(endsAt - now)}
            </div>
            <div
              className="track"
              role="progressbar"
              aria-label="Break elapsed"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
            >
              <div style={{ width: `${pct}%` }} />
            </div>
            <div className="unlock">
              {demo ? "Demo break ends at" : "Screen unlocks at"} <strong>{unlockLabel(endsAt, now)}</strong>
            </div>
          </section>
          {set ? (
            <section className="message">
              <h1>{set.slogan}</h1>
              <p>{set.subtitle}</p>
            </section>
          ) : null}
          {set ? (
            <section className="ideas">
              <h2>Make the most of your break</h2>
              <div className="cards">
                {set.activities.map((activity) => (
                  <div className="activity" key={activity.title}>
                    <div className="activity-head">
                      <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: activity.svg }} />
                      <span>{activity.title}</span>
                    </div>
                    <p>{activity.description}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </main>
        <footer>
          DEEP WORK. REAL BREAKS.
          {demo && <p className="demo-disclosure">Demo break. Other websites remain available.</p>}
          <div className="feedback">
            <button type="button" className="feedback-toggle" aria-expanded={!hidden} aria-controls="breaklock-feedback-content" onClick={toggleFeedback}>
              {hidden ? "Show feedback area" : "Hide feedback area"}
            </button>
            <div id="breaklock-feedback-content" className="feedback-content" hidden={hidden}>
              {review && <p>{review}</p>}
              <a className="review-link" href={REVIEW_URL} target="_blank" rel="noopener noreferrer">
                <span aria-hidden="true" className="feedback-star">★</span>Rate Breaklock
              </a>
              <p className="feedback-contact">
                Have suggestions or ideas? <a href={AUTHOR_CONTACT_URL} target="_blank" rel="noopener noreferrer">Contact the author</a>.
              </p>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
