import React from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  ColorStyleItem,
  resolveThemePreset,
  setColors,
  setThemeColor,
  setThemeMode,
} from "../../../store/slices/ThemeSlice";
import { Check } from "react-bootstrap-icons";
import Cookies from "js-cookie";
import GoBackButton from "../../Buttons/GoBackButton/GoBackButton";
import { RootState, AppDispatch } from "../../../store/store";

export default function Themes() {
  const dispatch = useDispatch<AppDispatch>();
  const themeMode = useSelector((state: RootState) => state.theme.themeMode);
  const themeColor = useSelector((state: RootState) => state.theme.themeColor);
  const colorStyle = useSelector((state: RootState) => state.theme.colorStyle);

  const isLight = themeMode === "white";
  const activePreset = resolveThemePreset(themeColor, colorStyle);

  const toggleTheme = (mode: string) => {
    dispatch(setThemeMode(mode));
    Cookies.set("themeMode", mode, { expires: 365 });
  };

  const changeThemeColor = (item: ColorStyleItem) => {
    dispatch(setThemeColor(item.color));
    dispatch(setColors(item.colors));
    Cookies.set("themeColor", item.color, { expires: 365 });
  };

  return (
    <div className="max-w-2xl mx-auto p-6 md:p-10 text-textColor">
      <div className="flex items-center gap-3 mb-8 border-b border-bg15 pb-4">
        <GoBackButton />
        <h2 className="text-2xl font-bold text-oppositeThemeMode">
          Themes &amp; Appearance
        </h2>
      </div>

      <div className="flex flex-col gap-8">
        {/* Mode Selector */}
        <section className="p-6 rounded-2xl bg-bg10/80 border border-bg20 shadow-md">
          <h3 className="text-lg font-bold text-oppositeThemeMode mb-4">
            Theme Mode
          </h3>
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              aria-pressed={isLight}
              onClick={() => toggleTheme("white")}
              className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl border font-semibold text-sm transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor cursor-pointer ${
                isLight
                  ? "border-oppositeThemeMode bg-oppositeThemeMode text-themeMode shadow-md"
                  : "border-bg20 hover:border-themeColor/50 bg-bg15 text-textColor"
              }`}
            >
              {isLight && <Check className="text-lg" aria-hidden="true" />}
              <span>Light Mode</span>
            </button>
            <button
              type="button"
              aria-pressed={!isLight}
              onClick={() => toggleTheme("black")}
              className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl border font-semibold text-sm transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor cursor-pointer ${
                !isLight
                  ? "border-oppositeThemeMode bg-oppositeThemeMode text-themeMode shadow-md"
                  : "border-bg20 hover:border-themeColor/50 bg-bg15 text-textColor"
              }`}
            >
              {!isLight && <Check className="text-lg" aria-hidden="true" />}
              <span>Dark Mode</span>
            </button>
          </div>
        </section>

        {/* Accent Color Selector */}
        <section className="p-6 rounded-2xl bg-bg10/80 border border-bg20 shadow-md">
          <div className="mb-4">
            <h3 className="text-lg font-bold text-oppositeThemeMode">
              Accent Color Theme
            </h3>
            <p className="text-xs opacity-75 mt-1">
              Calibrated for Light and Dark mode readability.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {colorStyle.map((item) => {
              const isSelected = activePreset.id === item.id;
              const swatchColor = isLight ? item.lightColor : item.darkColor;
              const checkColor = isLight
                ? item.onLightColor
                : item.onDarkColor;

              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => changeThemeColor(item)}
                  className={`p-3 rounded-xl border flex items-center gap-3 text-left transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-themeColor cursor-pointer ${
                    isSelected
                      ? "border-themeColor bg-bg20 shadow"
                      : "border-bg20 hover:border-bg30 bg-bg15/60"
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center shadow shrink-0"
                    style={{
                      backgroundColor: swatchColor,
                      color: checkColor,
                    }}
                  >
                    {isSelected && (
                      <Check className="text-sm font-bold" aria-hidden="true" />
                    )}
                  </span>
                  <span className="text-xs font-semibold text-oppositeThemeMode leading-snug">
                    {item.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
