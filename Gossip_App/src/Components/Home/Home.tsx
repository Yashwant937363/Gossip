import React from "react";
import {
  ArrowRight,
  Facebook,
  Instagram,
  Twitter,
  Whatsapp,
} from "react-bootstrap-icons";
import { useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { RootState } from "../../store/store";
import HeroChatDemo from "./demos/HeroChatDemo";
import BentoDemos from "./demos/BentoDemos";

export default function Home() {
  const navigate = useNavigate();
  const themeMode = useSelector((state: RootState) => state.theme.themeMode);
  const isLogin = useSelector((state: RootState) => state.user.isLogin);

  const stageTheme = themeMode === "white" ? "light" : "dark";

  const scrollToFeatures = () => {
    const el = document.getElementById("features");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="relative w-full overflow-x-clip text-textColor">
      {/* Ambient radial light behind hero — subtle ground depth, no boxed plate */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[540px] opacity-20"
        style={{
          background:
            "radial-gradient(60% 70% at 72% 28%, color-mix(in srgb, var(--theme-color) 28%, transparent), transparent 72%)",
        }}
      />

      {/* Hero Section */}
      <section className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
          <div className="lg:col-span-5 flex flex-col items-start text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-bg10 border border-bg20 text-xs font-medium text-oppositeThemeMode mb-5">
              <span
                className="w-2 h-2 rounded-full bg-themeColor"
                aria-hidden="true"
              />
              <span>Real-time AI messaging</span>
            </div>

            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.08] text-oppositeThemeMode mb-4 text-balance">
              Chat across every language, effortlessly.
            </h1>

            <p className="text-base sm:text-lg leading-relaxed text-textColor opacity-85 mb-8 max-w-[44ch]">
              Gossip pairs instant socket messaging and HD video calls with
              real-time translation, thread summaries, and image insights.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate(isLogin ? "/chat" : "/login")}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-semibold text-sm bg-oppositeThemeMode text-themeMode hover:opacity-90 active:scale-[0.97] transition-[transform,opacity] duration-150 ease-out cursor-pointer"
              >
                <span>{isLogin ? "Open Chats" : "Get Started"}</span>
                <ArrowRight className="text-sm" aria-hidden="true" />
              </button>

              {isLogin ? (
                <button
                  type="button"
                  onClick={() => navigate("/chatbot")}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-medium text-sm bg-bg10 text-oppositeThemeMode border border-bg20 hover:border-themeColor/60 active:scale-[0.97] transition-[transform,border-color] duration-150 ease-out cursor-pointer"
                >
                  <span>Open AI Chatbot</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={scrollToFeatures}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-medium text-sm bg-bg10 text-oppositeThemeMode border border-bg20 hover:border-themeColor/60 active:scale-[0.97] transition-[transform,border-color] duration-150 ease-out cursor-pointer"
                >
                  <span>Explore features</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 w-full min-w-0">
            <HeroChatDemo themeMode={stageTheme} />
          </div>
        </div>
      </section>

      {/* Bento Feature Grid */}
      <section
        id="features"
        className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 py-14 sm:py-20 scroll-mt-14"
      >
        <div className="max-w-2xl mb-10 sm:mb-12">
          <p className="text-xs font-semibold uppercase tracking-wider text-themeColor mb-2">
            Capabilities
          </p>
          <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-oppositeThemeMode mb-3 text-balance">
            Everything you need in one thread.
          </h2>
          <p className="text-sm sm:text-base text-textColor opacity-80 leading-relaxed">
            Built to keep global teams, friends, and video calls moving without
            extra tools.
          </p>
        </div>

        <BentoDemos themeMode={stageTheme} />
      </section>

      {/* Closing CTA */}
      <section className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <div className="rounded-2xl bg-bg5 border border-bg15 px-6 py-10 sm:px-12 sm:py-14 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-oppositeThemeMode mb-2">
              Ready to talk without barriers?
            </h2>
            <p className="text-sm sm:text-base text-textColor opacity-80 leading-relaxed">
              Start a translated conversation, summarize long threads, or launch
              a video call in seconds.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate(isLogin ? "/chat" : "/login/signup")}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-semibold text-sm bg-oppositeThemeMode text-themeMode hover:opacity-90 active:scale-[0.97] transition-[transform,opacity] duration-150 ease-out cursor-pointer"
            >
              <span>{isLogin ? "Go to Chats" : "Create account"}</span>
              <ArrowRight className="text-sm" aria-hidden="true" />
            </button>
            <Link
              to="/about"
              className="inline-flex items-center px-5 py-2.5 rounded-lg font-medium text-sm bg-bg10 text-oppositeThemeMode border border-bg20 hover:border-themeColor/60 active:scale-[0.97] transition-[transform,border-color] duration-150 ease-out"
            >
              About Gossip
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 w-full border-t border-bg15 bg-bg5/50">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-6 text-sm">
            <span className="font-semibold text-oppositeThemeMode">
              Gossip AI
            </span>
            <Link
              to="/about"
              className="opacity-75 hover:opacity-100 hover:text-themeColor transition-colors"
            >
              About
            </Link>
            <Link
              to={isLogin ? "/chat" : "/login"}
              className="opacity-75 hover:opacity-100 hover:text-themeColor transition-colors"
            >
              {isLogin ? "Chats" : "Sign In"}
            </Link>
          </div>

          <div className="flex items-center gap-6 text-textColor">
            <a
              href="#"
              aria-label="Facebook"
              className="flex items-center gap-2 opacity-75 hover:opacity-100 hover:text-themeColor transition-colors text-sm font-medium"
            >
              <Facebook className="text-lg" aria-hidden="true" />
              <span className="hidden sm:inline">Facebook</span>
            </a>
            <a
              href="#"
              aria-label="Instagram"
              className="flex items-center gap-2 opacity-75 hover:opacity-100 hover:text-themeColor transition-colors text-sm font-medium"
            >
              <Instagram className="text-lg" aria-hidden="true" />
              <span className="hidden sm:inline">Instagram</span>
            </a>
            <a
              href="#"
              aria-label="Twitter"
              className="flex items-center gap-2 opacity-75 hover:opacity-100 hover:text-themeColor transition-colors text-sm font-medium"
            >
              <Twitter className="text-lg" aria-hidden="true" />
              <span className="hidden sm:inline">Twitter</span>
            </a>
            <a
              href="#"
              aria-label="WhatsApp"
              className="flex items-center gap-2 opacity-75 hover:opacity-100 hover:text-themeColor transition-colors text-sm font-medium"
            >
              <Whatsapp className="text-lg" aria-hidden="true" />
              <span className="hidden sm:inline">WhatsApp</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
