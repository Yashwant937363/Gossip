import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import {
  ChatDots,
  GearWide,
  List,
  PersonFill,
  Robot,
  X,
} from "react-bootstrap-icons";
import { useDispatch, useSelector } from "react-redux";
import { changePreviousPath } from "../../store/slices/UISlice";
import { RootState, AppDispatch } from "../../store/store";

interface NavbarProps {
  title: string;
}

const navItemClass = ({ isActive }: { isActive: boolean }) =>
  `relative h-[45px] inline-flex items-center gap-1.5 px-3 text-[13.5px] transition-colors duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-themeColor ${
    isActive
      ? "font-semibold text-oppositeThemeMode"
      : "font-medium text-textColor opacity-75 hover:opacity-100 hover:text-oppositeThemeMode"
  }`;

const activeIndicator = (
  <motion.span
    layoutId="gossip-nav-indicator"
    aria-hidden="true"
    transition={{ type: "spring", stiffness: 520, damping: 38 }}
    className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-themeColor"
  />
);

const mobileNavItemClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor ${
    isActive
      ? "bg-bg15 text-oppositeThemeMode"
      : "text-textColor opacity-85 hover:opacity-100 hover:bg-bg10 hover:text-oppositeThemeMode"
  }`;

export default function Navbar({ title }: NavbarProps) {
  const dispatch = useDispatch<AppDispatch>();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const navContainerRef = useRef<HTMLElement>(null);

  const profile = useSelector((state: RootState) => state.user.profile);
  const isLogin = useSelector((state: RootState) => state.user.isLogin);
  const isOnline = useSelector((state: RootState) => state.user.online);
  const location = useLocation();

  const closeMenu = () => setIsMenuOpen(false);

  // Track last non-settings route for Settings back navigation
  useEffect(() => {
    if (!location.pathname.startsWith("/settings")) {
      dispatch(changePreviousPath(location.pathname));
    }
    setIsMenuOpen(false);
  }, [location.pathname, dispatch]);

  // Close mobile menu on Escape or outside pointer down
  useEffect(() => {
    if (!isMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (
        navContainerRef.current &&
        !navContainerRef.current.contains(e.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isMenuOpen]);

  const inChatRoute = location.pathname.startsWith("/chat");
  const statusLabel = isOnline ? "Connected" : "Offline";

  return (
    <>
      <header ref={navContainerRef} className="sticky top-0 z-50">
        <nav
          aria-label="Primary navigation"
          className="h-[45px] w-full px-4 sm:px-6 bg-bg10/85 backdrop-blur-md border-b border-bg15 text-textColor select-none flex items-center justify-between gap-4 relative z-20"
        >
          {/* Brand wordmark (uses Link + span so page h1 stays unique) */}
          <Link
            to="/"
            onClick={closeMenu}
            className="inline-flex items-center gap-2 text-sm font-bold tracking-tight text-oppositeThemeMode hover:opacity-90 active:scale-[0.98] transition-[opacity,transform] duration-150 ease-out rounded-md px-1.5 py-1 -ml-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor shrink-0"
          >
            <img
              src="/applogo.svg"
              alt=""
              aria-hidden="true"
              className="w-5 h-5"
            />
            <span>{title}</span>
          </Link>

          {/* Desktop navigation links */}
          <ul className="hidden sm:flex items-center gap-1">
            <li>
              <NavLink to="/" end className={navItemClass}>
                {({ isActive }) => (
                  <>
                    <span>Home</span>
                    {isActive && activeIndicator}
                  </>
                )}
              </NavLink>
            </li>
            <li>
              <NavLink to="/about" className={navItemClass}>
                {({ isActive }) => (
                  <>
                    <span>About</span>
                    {isActive && activeIndicator}
                  </>
                )}
              </NavLink>
            </li>
            {isLogin && (
              <>
                <li>
                  <NavLink to="/chat" className={navItemClass}>
                    {({ isActive }) => (
                      <>
                        <ChatDots className="text-xs" aria-hidden="true" />
                        <span>Chats</span>
                        {isActive && activeIndicator}
                      </>
                    )}
                  </NavLink>
                </li>
                <li>
                  <NavLink to="/chatbot" className={navItemClass}>
                    {({ isActive }) => (
                      <>
                        <Robot className="text-xs" aria-hidden="true" />
                        <span>AI Bot</span>
                        {isActive && activeIndicator}
                      </>
                    )}
                  </NavLink>
                </li>
              </>
            )}
          </ul>

          {/* Right controls: socket status / sign-in, settings/profile, mobile menu toggle */}
          <div className="flex items-center gap-2.5 shrink-0">
            {isLogin ? (
              <span
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-bg15 border border-bg20 text-textColor"
                aria-label={`Socket status: ${statusLabel}`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full ${
                    isOnline ? "bg-emerald-400" : "bg-rose-400"
                  }`}
                />
                <span>{statusLabel}</span>
              </span>
            ) : (
              <Link
                to="/login"
                className="hidden sm:inline-flex items-center px-3 py-1 rounded-md text-xs font-semibold bg-oppositeThemeMode text-themeMode hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor"
              >
                Sign In
              </Link>
            )}

            <NavLink
              to="/settings"
              onClick={closeMenu}
              aria-label={
                isLogin
                  ? `Settings (${statusLabel})`
                  : "Settings"
              }
              title={isLogin ? `Settings · ${statusLabel}` : "Settings"}
              className={({ isActive }) =>
                `relative w-8 h-8 rounded-full flex items-center justify-center border transition-[border-color,transform,background-color] duration-150 ease-out active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor ${
                  isActive
                    ? "border-themeColor bg-bg15"
                    : "border-bg20 bg-bg15/70 hover:border-themeColor/60"
                }`
              }
            >
              {!inChatRoute && profile && isLogin ? (
                <img
                  src={profile}
                  alt="Profile"
                  className="w-full h-full object-cover rounded-full outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                />
              ) : !inChatRoute ? (
                <PersonFill
                  className="text-sm text-textColor"
                  aria-hidden="true"
                />
              ) : (
                <GearWide
                  className="text-sm text-textColor"
                  aria-hidden="true"
                />
              )}
            </NavLink>

            <button
              ref={menuButtonRef}
              type="button"
              className="sm:hidden inline-flex items-center justify-center w-8 h-8 rounded-md text-xl text-textColor hover:bg-bg15 hover:text-oppositeThemeMode active:scale-[0.95] transition-[color,background-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-label="Toggle Navigation Menu"
              aria-expanded={isMenuOpen}
              aria-controls="mobile-nav-menu"
            >
              {isMenuOpen ? (
                <X aria-hidden="true" />
              ) : (
                <List aria-hidden="true" />
              )}
            </button>
          </div>
        </nav>

        {/* Mobile navigation drawer */}
        {isMenuOpen && (
          <div
            id="mobile-nav-menu"
            className="sm:hidden absolute top-[45px] inset-x-0 bg-bg10/95 backdrop-blur-md border-b border-bg20 shadow-xl px-4 py-3 overscroll-contain animate-slideDown"
          >
            <ul className="flex flex-col gap-1" onClick={closeMenu}>
              <li>
                <NavLink to="/" end className={mobileNavItemClass}>
                  Home
                </NavLink>
              </li>
              <li>
                <NavLink to="/about" className={mobileNavItemClass}>
                  About
                </NavLink>
              </li>
              {isLogin ? (
                <>
                  <li>
                    <NavLink to="/chat" className={mobileNavItemClass}>
                      <ChatDots className="text-sm" aria-hidden="true" />
                      <span>Chats</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to="/chatbot" className={mobileNavItemClass}>
                      <Robot className="text-sm" aria-hidden="true" />
                      <span>AI Bot</span>
                    </NavLink>
                  </li>
                </>
              ) : (
                <li className="pt-2 mt-1 border-t border-bg15">
                  <Link
                    to="/login"
                    className="flex items-center justify-center w-full py-2 rounded-lg text-sm font-semibold bg-oppositeThemeMode text-themeMode active:scale-[0.98] transition-transform duration-150 ease-out"
                  >
                    Sign In
                  </Link>
                </li>
              )}
            </ul>
          </div>
        )}
      </header>
      <Outlet />
    </>
  );
}
