import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Avatar,
  Badge,
  Bar,
  Button,
  Count,
  Icon,
  Segmented,
  Stage,
  States,
  Text,
  useReducedMotion,
  type Act,
  type Theme,
} from "../../../kit";
import "./gossipLook.css";

const STEP = 110;
const LEAD = 400;

type Beat = { on: boolean };
const before: Beat = { on: false };
const after: Beat = { on: true };

const beat = (i: number) => async (a: Act<Beat>) => {
  await a.wait(LEAD + i * STEP);
  await a.set({ on: true });
};

function usePictureSize(fallbackWidth = 340, fallbackHeight = 190) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({
    width: fallbackWidth,
    height: fallbackHeight,
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const nextW = Math.round(el.clientWidth);
      const nextH = Math.round(el.clientHeight);
      if (nextW > 0 && nextH > 0) {
        setSize((prev) =>
          prev.width === nextW && prev.height === nextH
            ? prev
            : { width: nextW, height: nextH },
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return [ref, size] as const;
}

function useInView<T extends Element>(delay = 0) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        timer = window.setTimeout(() => setSeen(true), delay);
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(timer);
    };
  }, [delay]);

  return [ref, seen] as const;
}

interface BentoDemosProps {
  themeMode: Theme;
}

/* 1. Real-Time Translation (2 x 1, Hero UI) */
function TranslationTile({ themeMode }: BentoDemosProps) {
  const [pictureRef, size] = usePictureSize(560, 204);

  return (
    <section className="gb-tile gb-tile--wide gb-tile--translate">
      <p className="gb-copy">
        <strong>Real-time translation.</strong> Read every incoming message in
        your preferred language without switching tabs.
      </p>
      <div ref={pictureRef} className="gb-picture">
        <Stage<Beat>
          width={size.width}
          height={size.height}
          initial={before}
          poster={after}
          play="once"
          script={beat(0)}
          theme={themeMode}
          className="look-gossip"
        >
          {(s) => (
            <div className="gb-trans-card">
              <div className="gb-trans-header">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Avatar name="Luc" tone="person" size={24} />
                  <Text style={{ fontSize: 12.5, fontWeight: 600 }}>Luc</Text>
                </div>
                <Badge
                  tone={s.on ? "accent" : "neutral"}
                  icon={<Icon name="globe" size={11} />}
                >
                  <States
                    value={s.on ? "en" : "fr"}
                    states={{
                      fr: <span>French</span>,
                      en: <span>FR → EN</span>,
                    }}
                  />
                </Badge>
              </div>
              <div className="gb-trans-msg">
                <States
                  value={s.on ? "en" : "fr"}
                  align="start"
                  states={{
                    fr: <span>On se retrouve au studio à 18h ?</span>,
                    en: <span>Shall we meet at the studio at 6 PM?</span>,
                  }}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <Bar w={140} h={22} r={10} tone={2} />
              </div>
            </div>
          )}
        </Stage>
      </div>
    </section>
  );
}

/* 2. Global Speed & Languages (1 x 1, Stat) */
function SpeedStatTile() {
  const reduced = useReducedMotion();
  const [tileRef, seen] = useInView<HTMLElement>(LEAD + STEP);
  const active = reduced || seen;

  return (
    <section ref={tileRef} className="gb-tile gb-tile--stat">
      <p className="gb-copy">
        <strong>Built for instant flow.</strong> Low-latency sockets keep every
        conversation feeling live.
      </p>
      <div className="gb-stat-body">
        <span className="gb-stat-lead">Supported across</span>
        <div className="gb-stat-num">
          <span className="gb-stat-accent">{active ? "50+" : "12+"}</span>
        </div>
        <span className="gb-stat-sub">Languages translated in real time</span>
      </div>
    </section>
  );
}

/* 3. Personalized AI Chatbot (1 x 2 on desktop, 1 x 1 on smaller) */
function ToneChatbotTile({ themeMode }: BentoDemosProps) {
  const [pictureRef, size] = usePictureSize(320, 184);
  const isTall = size.height >= 260;

  return (
    <section className="gb-tile gb-tile--tone">
      <p className="gb-copy">
        <strong>Personalized AI chatbot.</strong> Match your mood with Friendly,
        Formal, or Sarcastic tones.
      </p>
      <div ref={pictureRef} className="gb-picture gb-picture--tall">
        <Stage<Beat>
          width={size.width}
          height={size.height}
          initial={before}
          poster={after}
          play="once"
          script={beat(2)}
          theme={themeMode}
          className="look-gossip"
        >
          {(s) => (
            <div className="gb-tone-wrap">
              {isTall && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    marginBottom: "auto",
                    paddingTop: 12,
                  }}
                >
                  <Bar w={130} h={22} r={10} tone={1} />
                  <div className="gb-tone-prompt">
                    Should I schedule one more sync today?
                  </div>
                </div>
              )}

              <Segmented
                items={["Friendly", "Formal", "Sarcastic"]}
                value={s.on ? 2 : 0}
              />

              <div className="gb-tone-reply">
                <States
                  value={s.on ? "sarcastic" : "friendly"}
                  align="start"
                  states={{
                    friendly: (
                      <span>
                        Happy to help! Let&apos;s organize your afternoon tasks.
                      </span>
                    ),
                    sarcastic: (
                      <span>
                        Oh sure, another meeting that could have been a text.
                      </span>
                    ),
                  }}
                />
              </div>

              {isTall && (
                <div className="gb-tone-compose">
                  <Bar w={138} h={8} tone={2} />
                  <Badge tone="accent">Tone: {s.on ? "Sarcastic" : "Friendly"}</Badge>
                </div>
              )}
            </div>
          )}
        </Stage>
      </div>
    </section>
  );
}

/* 4. Chat Summarization (1 x 1, Component) */
function SummaryTile({ themeMode }: BentoDemosProps) {
  const [pictureRef, size] = usePictureSize(320, 176);

  return (
    <section className="gb-tile gb-tile--summary">
      <p className="gb-copy">
        <strong>Chat summarization.</strong> Condense lengthy threads into clear
        takeaways in one click.
      </p>
      <div ref={pictureRef} className="gb-picture">
        <Stage<Beat>
          width={size.width}
          height={size.height}
          initial={before}
          poster={after}
          play="once"
          script={beat(3)}
          theme={themeMode}
          className="look-gossip"
        >
          {(s) => (
            <div className="gb-sum-card">
              <div className="gb-sum-head">
                <span>Design Sync</span>
                <span className="gb-sum-count">
                  <Count value={s.on ? 3 : 124} />{" "}
                  {s.on ? "takeaways" : "messages"}
                </span>
              </div>
              <States
                value={s.on ? "done" : "loading"}
                align="start"
                states={{
                  loading: (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 7,
                      }}
                    >
                      <Bar w={168} h={7} tone={3} />
                      <Bar w={128} h={7} tone={2} />
                    </div>
                  ),
                  done: (
                    <div className="gh-sat-bullets">
                      <div className="gh-sat-line">
                        <span className="gh-sat-dot" />
                        <span>Launch moved to Friday 10 AM</span>
                      </div>
                      <div className="gh-sat-line">
                        <span className="gh-sat-dot" />
                        <span>Alex owns final QA pass</span>
                      </div>
                    </div>
                  ),
                }}
              />
              <Bar w="52%" h={6} tone={1} />
            </div>
          )}
        </Stage>
      </div>
    </section>
  );
}

/* 5. Image Recognition (1 x 1, Object / Media Inspector) */
function ImageInsightsTile({ themeMode }: BentoDemosProps) {
  const [pictureRef, size] = usePictureSize(320, 176);

  return (
    <section className="gb-tile gb-tile--image">
      <p className="gb-copy">
        <strong>Image recognition.</strong> Detect landmarks, objects, and
        context inside shared photos.
      </p>
      <div ref={pictureRef} className="gb-picture">
        <Stage<Beat>
          width={size.width}
          height={size.height}
          initial={before}
          poster={after}
          play="once"
          script={beat(4)}
          theme={themeMode}
          className="look-gossip"
        >
          {(s) => (
            <div className="gb-img-card">
              <div className="gb-img-file">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Icon name="file" size={14} />
                  <Text style={{ fontSize: 12, fontWeight: 600 }}>
                    shibuya_night.jpg
                  </Text>
                </div>
                <Badge tone={s.on ? "success" : "neutral"}>
                  {s.on ? "Analyzed" : "1.4 MB"}
                </Badge>
              </div>
              <States
                value={s.on ? "done" : "loading"}
                align="start"
                states={{
                  loading: <Bar w={156} h={10} tone={2} />,
                  done: (
                    <div className="gb-img-tags">
                      <Badge tone="accent">Shibuya Crossing</Badge>
                      <Badge tone="neutral">Landmark</Badge>
                      <Badge tone="neutral">Night</Badge>
                    </div>
                  ),
                }}
              />
              <Bar w="44%" h={6} tone={1} />
            </div>
          )}
        </Stage>
      </div>
    </section>
  );
}

/* 6. HD Video Calls & Virtual Background (2 x 1, Call UI) */
function VideoCallTile({ themeMode }: BentoDemosProps) {
  const [pictureRef, size] = usePictureSize(560, 196);

  return (
    <section className="gb-tile gb-tile--wide gb-tile--call">
      <p className="gb-copy">
        <strong>Video calls &amp; virtual backgrounds.</strong> Swap your room
        for a clean studio backdrop during live calls.
      </p>
      <div ref={pictureRef} className="gb-picture gb-picture--call">
        <Stage<Beat>
          width={size.width}
          height={size.height}
          initial={before}
          poster={after}
          play="once"
          script={beat(5)}
          theme={themeMode}
          className="look-gossip"
        >
          {(s) => (
            <div className="gb-call-frame">
              <div className="gb-call-grid">
                <div className="gb-call-tile" data-bg={s.on ? "studio" : "raw"}>
                  <Avatar name="You" tone="accent" size={38} />
                  <div className="gb-call-badge-row">
                    <span className="gb-call-name">You</span>
                    <Badge tone={s.on ? "accent" : "neutral"}>
                      {s.on ? "Studio BG" : "Camera"}
                    </Badge>
                  </div>
                </div>
                <div className="gb-call-tile">
                  <Avatar name="Alex" tone="person" size={38} />
                  <div className="gb-call-badge-row">
                    <span className="gb-call-name">Alex</span>
                    <Badge tone="success" dot>
                      HD
                    </Badge>
                  </div>
                </div>
              </div>
              <div className="gb-call-controls">
                <div className="gb-call-btns">
                  <Button size="small" variant="secondary">
                    Mute
                  </Button>
                  <Button
                    size="small"
                    variant={s.on ? "primary" : "secondary"}
                  >
                    {s.on ? "Studio BG On" : "Virtual BG"}
                  </Button>
                </div>
                <Button size="small" variant="danger">
                  Leave
                </Button>
              </div>
            </div>
          )}
        </Stage>
      </div>
    </section>
  );
}

export default function BentoDemos({ themeMode }: BentoDemosProps) {
  return (
    <div className="gossip-bento">
      <div className="gb-grid">
        <TranslationTile themeMode={themeMode} />
        <SpeedStatTile />
        <ToneChatbotTile themeMode={themeMode} />
        <SummaryTile themeMode={themeMode} />
        <ImageInsightsTile themeMode={themeMode} />
        <VideoCallTile themeMode={themeMode} />
      </div>
    </div>
  );
}
