import React from "react";
import {
  Avatar,
  Badge,
  Bar,
  Button,
  Card,
  Collapse,
  Field,
  Icon,
  Row,
  Stage,
  States,
  Text,
  Window,
  type Act,
  type Theme,
} from "../../../kit";
import "./gossipLook.css";

type HeroState = {
  translated: boolean;
  focused: boolean;
  draft: string;
  replied: boolean;
  summary: boolean;
};

const REPLY = "Sounds good, see you at 7!";

const initial: HeroState = {
  translated: false,
  focused: false,
  draft: "",
  replied: false,
  summary: false,
};

const poster: HeroState = {
  translated: true,
  focused: false,
  draft: "",
  replied: true,
  summary: true,
};

const REST = {
  wide: { x: 520, y: 240 },
  compact: { x: 265, y: 235 },
};

const FILLER_CHATS = [
  { w: 68, sub: 92 },
  { w: 54, sub: 78 },
  { w: 76, sub: 64 },
];

async function script(a: Act<HeroState>) {
  await a.wait(650);

  // 1. Translate Sofia's incoming message inline
  await a.move({ at: "translate", x: 0.8, y: 0.5 });
  await a.wait(220);
  await a.click();
  await a.set({ translated: true });
  await a.wait(900);

  // 2. Focus composer, type reply, and send
  await a.move({ at: "composer", x: 0.3, y: 0.5 });
  await a.click();
  await a.set({ focused: true });
  await a.type("draft", REPLY, { interval: 32 });
  await a.wait(280);
  await a.move({ at: "send", x: 0.5, y: 0.5 });
  await a.click();
  await a.set({ replied: true, draft: "", focused: false });
  await a.wait(850);

  // 3. Open the AI Thread Summary satellite
  await a.move({ at: "summarize", x: 0.8, y: 0.5 });
  await a.wait(200);
  await a.click();
  await a.set({ summary: true });

  // Hold payoff cleanly
  await a.move("rest");
  await a.wait(2500);

  // Reverse-stagger reset back to initial
  await a.set({ summary: false });
  await a.wait(220);
  await a.set({ replied: false });
  await a.wait(200);
  await a.set({ translated: false });
  await a.wait(450);
}

interface HeroChatDemoProps {
  themeMode: Theme;
}

export default function HeroChatDemo({ themeMode }: HeroChatDemoProps) {
  return (
    <Stage
      width={680}
      height={380}
      compact={{ below: 540, width: 358, height: 360 }}
      initial={initial}
      poster={poster}
      script={script}
      theme={themeMode}
      cursor={{ at: REST, style: "arrow", ripple: true }}
      className="look-gossip gh-stage"
    >
      {(s, _rect, layout) => {
        const isCompact = layout === "compact";

        const sidebar = isCompact ? undefined : (
          <div className="gh-sidebar">
            <div className="gh-sidebar-label">Gossip</div>
            <Row
              pad={8}
              selected
              lead={<Avatar name="Sofia" tone="accent" size={26} />}
              title={<Text>Sofia</Text>}
              subtitle={<Text>ES · Active now</Text>}
            />
            {FILLER_CHATS.map((item, idx) => (
              <Row
                key={idx}
                pad={8}
                lead={<Avatar plain size={26} />}
                title={<Bar w={item.w} h={7} tone={3} />}
                subtitle={<Bar w={item.sub} h={5} tone={2} />}
              />
            ))}
          </div>
        );

        const toolbar = (
          <div className="gh-toolbar">
            <Button
              data-target="summarize"
              size="small"
              variant={s.summary ? "primary" : "secondary"}
              icon={<Icon name="file" size={12} />}
            >
              {s.summary ? "Summarized" : "Summarize"}
            </Button>
          </div>
        );

        return (
          <>
            <Window
              title="Sofia"
              sidebar={sidebar}
              sidebarWidth={168}
              toolbar={toolbar}
              className="gh-window"
            >
              <div className="gh-thread-wrap">
                <div className="gh-msg-list">
                  {/* Quiet context row from earlier in the thread */}
                  <div className="gh-msg-row">
                    <Bar w={isCompact ? 132 : 178} h={24} r={10} tone={2} />
                  </div>

                  {/* Sofia's Spanish message -> translated inline */}
                  <div className="gh-msg-row">
                    <div className="gh-bubble gh-bubble--them gh-bubble--translated">
                      <div className="gh-lang-row">
                        <span className="gh-lang-tag">
                          <Icon name="globe" size={11} />
                          <States
                            value={s.translated ? "en" : "es"}
                            align="start"
                            states={{
                              es: <span>Español</span>,
                              en: <span>ES → EN</span>,
                            }}
                          />
                        </span>
                        <Button
                          data-target="translate"
                          size="small"
                          variant={s.translated ? "tertiary" : "secondary"}
                        >
                          {s.translated ? "Translated" : "Translate"}
                        </Button>
                      </div>
                      <States
                        value={s.translated ? "en" : "es"}
                        align="start"
                        states={{
                          es: <span>¿Nos vemos a las 7 cerca del café?</span>,
                          en: <span>Meet at 7 near the café?</span>,
                        }}
                      />
                    </div>
                  </div>

                  {/* User's reply */}
                  <Collapse open={s.replied} reveal="drop" from="below">
                    <div className="gh-msg-row gh-msg-row--me">
                      <div className="gh-bubble gh-bubble--me">{REPLY}</div>
                    </div>
                  </Collapse>
                </div>

                {/* Composer built from kit Field + Button */}
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Field
                      value={s.draft}
                      focused={s.focused}
                      placeholder="Write a message..."
                      box={{ "data-target": "composer" }}
                    />
                  </div>
                  <Button
                    data-target="send"
                    size="medium"
                    variant="primary"
                    icon={<Icon name="send" size={12} />}
                  >
                    Send
                  </Button>
                </div>
              </div>
            </Window>

            {/* Summary Satellite Card straddling the lower-left edge */}
            <Card
              pad="small"
              gap={8}
              lift
              className="gh-satellite"
              data-show={s.summary}
            >
              <div className="gh-sat-head" style={{ marginBottom: 0 }}>
                <span className="gh-sat-title">Thread summary</span>
                <Badge tone="accent">2 points</Badge>
              </div>
              <div className="gh-sat-bullets">
                <div className="gh-sat-line">
                  <span className="gh-sat-dot" />
                  <span>Meet Sofia at 7:00 PM</span>
                </div>
                <div className="gh-sat-line">
                  <span className="gh-sat-dot" />
                  <span>Location: Café on 5th</span>
                </div>
              </div>
            </Card>
          </>
        );
      }}
    </Stage>
  );
}
