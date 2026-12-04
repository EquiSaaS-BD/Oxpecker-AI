"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const PRIMARY_BRAND_COLOR = "var(--color-primary, #0284c7)";

function normalizeHrefToPathAndQuery(rawUrl: string | URL | null | undefined): string | null {
  if (!rawUrl || typeof window === "undefined") return null;
  try {
    const parsed = new URL(String(rawUrl), window.location.href);
    if (parsed.origin !== window.location.origin) return null;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

function getCurrentRouteKey(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.pathname}${window.location.search}`;
}

function TopLoadingBarInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname || ""}${searchParams?.toString() ? `?${searchParams.toString()}` : ""}`;

  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);

  const activeRef = useRef(false);
  const lastCommittedRouteRef = useRef(routeKey);
  const trickleTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blockedCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAllTimers = useCallback(() => {
    if (trickleTimerRef.current) {
      clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (finishTimerRef.current) {
      clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (blockedCheckTimerRef.current) {
      clearTimeout(blockedCheckTimerRef.current);
      blockedCheckTimerRef.current = null;
    }
  }, []);

  const finishLoading = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    if (trickleTimerRef.current) {
      clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (blockedCheckTimerRef.current) {
      clearTimeout(blockedCheckTimerRef.current);
      blockedCheckTimerRef.current = null;
    }

    setProgress(1);
    finishTimerRef.current = setTimeout(() => {
      setVisible(false);
      hideTimerRef.current = setTimeout(() => {
        if (!activeRef.current) {
          setProgress(0);
        }
      }, 220);
    }, 160);
  }, []);

  const startLoading = useCallback(
    (quickPulse = false) => {
      clearAllTimers();
      activeRef.current = true;
      setVisible(true);
      setProgress(0.18);

      if (quickPulse) {
        blockedCheckTimerRef.current = setTimeout(() => {
          finishLoading();
        }, 220);
        return;
      }

      trickleTimerRef.current = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 0.9) return prev;
          const step = Math.max(0.015, (0.9 - prev) * 0.16);
          return Math.min(0.9, prev + step);
        });
      }, 180);

      // Guaranteed failsafe: never leave a frozen bar under any network/cancelled navigation condition
      safetyTimerRef.current = setTimeout(() => {
        finishLoading();
      }, 6500);
    },
    [clearAllTimers, finishLoading]
  );

  // Complete cleanly whenever the committed Next.js App Router path/query updates
  useEffect(() => {
    if (lastCommittedRouteRef.current !== routeKey) {
      lastCommittedRouteRef.current = routeKey;
      finishLoading();
    } else if (activeRef.current) {
      finishLoading();
    }
  }, [routeKey, finishLoading]);

  // Global navigation event hooks: anchor clicks, pushState/replaceState, popstate, error & custom triggers
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute("download")) return;
      const anchorTarget = anchor.getAttribute("target");
      if (anchorTarget && anchorTarget !== "_self") return;

      const rawHref = anchor.getAttribute("href") || "";
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:") ||
        rawHref.startsWith("blob:")
      ) {
        return;
      }

      const nextRouteKey = normalizeHrefToPathAndQuery(anchor.href);
      if (!nextRouteKey) return;

      const currentKey = getCurrentRouteKey();
      if (nextRouteKey === currentKey) {
        // Same-route click (e.g. blocked or current active tab): pulse briefly and complete
        startLoading(true);
        return;
      }

      startLoading(false);
    };

    const handlePopState = () => {
      queueMicrotask(() => {
        if (getCurrentRouteKey() !== lastCommittedRouteRef.current) {
          startLoading(false);
        } else {
          startLoading(true);
        }
      });
    };

    const handleNavStartEvent = () => {
      startLoading(false);
    };

    const handleNavDoneEvent = () => {
      finishLoading();
    };

    const handleUnhandledFail = () => {
      if (activeRef.current) {
        finishLoading();
      }
    };

    // Wrap history.pushState & replaceState without breaking Next.js internals
    const origPushState = window.history.pushState.bind(window.history);
    const origReplaceState = window.history.replaceState.bind(window.history);

    window.history.pushState = function (
      data: any,
      unused: string,
      url?: string | URL | null
    ) {
      const prevKey = getCurrentRouteKey();
      const nextKey = normalizeHrefToPathAndQuery(url);
      origPushState(data, unused, url);
      queueMicrotask(() => {
        if (nextKey && nextKey !== prevKey) {
          if (!activeRef.current && nextKey !== lastCommittedRouteRef.current) {
            startLoading(false);
          }
        } else if (activeRef.current) {
          finishLoading();
        }
      });
    };

    window.history.replaceState = function (
      data: any,
      unused: string,
      url?: string | URL | null
    ) {
      const prevKey = getCurrentRouteKey();
      const nextKey = normalizeHrefToPathAndQuery(url);
      origReplaceState(data, unused, url);
      queueMicrotask(() => {
        if (nextKey && nextKey !== prevKey && !activeRef.current && nextKey !== lastCommittedRouteRef.current) {
          startLoading(false);
        } else if (nextKey === prevKey && activeRef.current) {
          finishLoading();
        }
      });
    };

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("oxpecker:nav-start", handleNavStartEvent);
    window.addEventListener("oxpecker:nav-done", handleNavDoneEvent);
    window.addEventListener("error", handleUnhandledFail);
    window.addEventListener("unhandledrejection", handleUnhandledFail);

    return () => {
      window.history.pushState = origPushState;
      window.history.replaceState = origReplaceState;
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("oxpecker:nav-start", handleNavStartEvent);
      window.removeEventListener("oxpecker:nav-done", handleNavDoneEvent);
      window.removeEventListener("error", handleUnhandledFail);
      window.removeEventListener("unhandledrejection", handleUnhandledFail);
      clearAllTimers();
    };
  }, [clearAllTimers, finishLoading, startLoading]);

  return (
    <div
      id="oxpecker-top-loading-bar"
      aria-hidden="true"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        height: "3px",
        zIndex: 2147483647,
        pointerEvents: "none",
        overflow: "hidden",
        backgroundColor: "transparent",
      }}
    >
      <div
        data-testid="top-loading-bar-fill"
        data-active={visible ? "true" : "false"}
        style={{
          width: "100%",
          height: "100%",
          backgroundColor: PRIMARY_BRAND_COLOR,
          boxShadow: "none",
          backgroundImage: "none",
          transformOrigin: "0% 50%",
          transform: `scaleX(${progress})`,
          opacity: visible ? 1 : 0,
          transition:
            progress === 0
              ? "none"
              : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out",
          willChange: "transform, opacity",
        }}
      />
    </div>
  );
}

export function TopLoadingBar() {
  return (
    <Suspense fallback={null}>
      <TopLoadingBarInner />
    </Suspense>
  );
}
