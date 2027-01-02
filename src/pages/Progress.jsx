import React, { useEffect, useState } from "react";
import Icon from "../lib/icons.jsx";
import { STAGES, STAGE_ORDER } from "../lib/constants.js";
import { fmtDuration, shortName } from "../lib/format.js";

export default function Progress({ run, source, onCancel, onRetry, onHome, result, onResults }) {
  const [elapsed, setElapsed] = useState(0);
  const [showLogs, setShowLogs] = useState(false);

  useEffect(() => {
    if (!run.running) return undefined;
    const timer = setInterval(() => {
      setElapsed(Math.round((Date.now() - (run.startedAt || Date.now())) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [run.running, run.startedAt]);

  const percent = run.error ? Math.max(2, run.percent) : Math.max(0, Math.min(100, run.percent || 0));
  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percent / 100) * circumference;
  const doneCount = STAGE_ORDER.filter((id) => run.stages?.[id] === "done").length;
  const activeStage = STAGE_ORDER.find((id) => run.stages?.[id] === "running");
  const failedStage = run.errorStage || STAGE_ORDER.find((id) => run.stages?.[id] === "error") || activeStage;
  const isLiveSource = source?.kind === "live" || source?.isLive;
  const errorTitle = failedStage === "download"
    ? (isLiveSource ? "Canlı yayın kaydedilemedi" : "Video indirilemedi")
    : "Klip oluşturulamadı";
  const title = source?.title || source?.name || "Videon";
  const stageLabel = (id) => (id === "download" && isLiveSource ? "Canlı yayın kaydediliyor" : STAGES[id]);

  const eta = run.running && percent > 2
    ? Math.max(0, Math.round((elapsed * (100 - percent)) / percent))
    : null;
  const statusText = run.error
    ? "İşlem durdu"
    : run.running
      ? `${stageLabel(activeStage) || "Hazırlanıyor"}…`
      : "Tamamlandı";

  return (
    <div className="progress-page">
      <div className="progress-head">
        <span className={`run-state ${run.error ? "bad" : run.running ? "live" : "ok"}`}>
          <span className="run-dot" />
          {run.error ? "Hata" : run.running ? "İşleniyor" : "Bitti"}
        </span>
        <h1>{shortName(title, 62)}</h1>
        <p>{statusText} · Tamamı bu bilgisayarda işleniyor, hiçbir yere yüklenmiyor.</p>
      </div>

      <div className={`card progress-main ${run.error ? "has-error" : ""}`}>
        <div className="progress-top">
          <div className="ring-wrap">
            <svg viewBox="0 0 148 148" className="ring">
              <circle className="ring-track" cx="74" cy="74" r={radius} />
              <circle
                className="ring-fill"
                cx="74"
                cy="74"
                r={radius}
                strokeDasharray={circumference}
                strokeDashoffset={offset}
              />
            </svg>
            <div className="ring-label">
              <b>{run.error ? "!" : `${percent}%`}</b>
              <span>{run.error ? "durdu" : run.running ? `${doneCount}/${STAGE_ORDER.length} aşama` : "hazır"}</span>
            </div>
          </div>

          <div className="progress-summary">
            <div className="summary-meta">
              <span><Icon name="clock" size={14} /> {elapsed} sn</span>
              {eta !== null ? <span><Icon name="clock" size={14} /> ~{fmtDuration(eta)} kaldı</span> : null}
              <span><Icon name="film" size={14} /> {fmtDuration(source?.duration)}</span>
              <span><Icon name="scissors" size={14} /> {run.clips?.length || 0} klip</span>
              {run.queue ? (
                <span><Icon name="grid" size={14} /> Sıra {run.queue.index}/{run.queue.total}</span>
              ) : null}
            </div>
            <div className="progress-track" aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>

            {run.error ? (
              <div className="run-error-block">
                <div className="run-error">
                  <Icon name="alert" size={16} />
                  <div>
                    <b>{errorTitle}</b>
                    <p>{run.error}</p>
                    {run.errorDetail ? (
                      <details className="run-error-detail">
                        <summary>Teknik ayrıntı</summary>
                        <p>{run.errorDetail}</p>
                      </details>
                    ) : null}
                    {Array.isArray(run.errorList) && run.errorList.length ? (
                      <ul className="run-error-list">
                        {run.errorList.slice(1).map((line, idx) => <li key={idx}>{line}</li>)}
                      </ul>
                    ) : null}
                  </div>
                </div>
                <div className="run-error-actions">
                  {onRetry ? (
                    <button type="button" className="btn primary" onClick={onRetry}>
                      <Icon name="refresh" size={15} /> Tekrar dene
                    </button>
                  ) : null}
                  <button type="button" className="btn ghost" onClick={onHome}>
                    <Icon name="home" size={15} /> Ana sayfaya dön
                  </button>
                </div>
              </div>
            ) : run.running ? (
              <div className="progress-actions">
                <button type="button" className="btn ghost" onClick={onCancel}>
                  <Icon name="x" size={15} /> Durdur
                </button>
                <p className="helper">Pencereyi kapatsan bile işlem devam eder.</p>
              </div>
            ) : (
              <div className="progress-actions">
                <button type="button" className="btn primary" onClick={onResults} disabled={!result?.clips?.length}>
                  Klipleri gör <Icon name="arrow" size={16} />
                </button>
                <button type="button" className="btn ghost" onClick={onHome}>
                  Yeni video
                </button>
              </div>
            )}
          </div>
        </div>

        <ol className="run-stages">
          {STAGE_ORDER.map((id) => {
            const state = run.stages?.[id] || "pending";
            return (
              <li key={id} className={state}>
                <span className="stage-icon">
                  {state === "done" ? <Icon name="check" size={13} /> : state === "error" ? <Icon name="x" size={13} /> : state === "running" ? <span className="spin" /> : null}
                </span>
                <span className="stage-name">{stageLabel(id)}</span>
                <span className="stage-tag">
                  {state === "done" ? "tamam" : state === "error" ? "hata" : state === "running" ? "çalışıyor" : "bekliyor"}
                </span>
              </li>
            );
          })}
        </ol>

        {run.clips?.length ? (
          <div className="run-clips">
            <div className="run-clips-head">
              <b>Hazırlanan klipler</b>
              <span>{run.clips.length} / {run.expected || "?"}</span>
            </div>
            <div className="run-clip-row">
              {run.clips.map((clip) => (
                <div className="run-clip" key={clip.index}>
                  {clip.thumb ? (
                    <img src={window.kesit?.mediaUrl(clip.thumb)} alt="" />
                  ) : (
                    <span className="run-clip-fallback"><Icon name="film" size={16} /></span>
                  )}
                  <b>#{clip.index}</b>
                  <small>{fmtDuration(clip.duration)}</small>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="log-box">
          <button type="button" className="log-toggle" onClick={() => setShowLogs((value) => !value)}>
            <Icon name="chevron" size={14} className={showLogs ? "down" : ""} />
            İşlem günlüğü
            <span>{run.logs?.length || 0}</span>
          </button>
          {showLogs ? (
            <pre className="logs">{run.logs?.length ? run.logs.join("\n") : "Henüz kayıt yok."}</pre>
          ) : null}
        </div>
      </div>
    </div>
  );
}
