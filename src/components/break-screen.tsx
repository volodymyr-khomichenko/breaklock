import breakCss from "../../extension/break.css?inline";
import { formatBreak, progressPercent, unlockLabel, type BreakSet } from "../../extension/break-sets.js";
import { REVIEW_URL } from "../../extension/reviews.js";

export function BreakScreen({
  set,
  endsAt,
  breakMinutes,
  now,
  demo,
  review,
}: {
  set: BreakSet | null;
  endsAt: number;
  breakMinutes: number;
  now: number;
  demo: boolean;
  review: string | null;
}) {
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
            {review && <span>{review}</span>}
            <a href={REVIEW_URL} target="_blank" rel="noopener noreferrer">Rate Breaklock</a>
          </div>
        </footer>
      </div>
    </>
  );
}
