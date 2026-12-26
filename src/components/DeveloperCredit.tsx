import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check } from "lucide-react";

const DEV_HANDLE = "@BeingMarsa";

interface SocialPlatform {
  id: string;
  label: string;
  url: string;
  icon: React.ReactNode;
}

const SOCIAL_PLATFORMS: SocialPlatform[] = [
  {
    id: "github",
    label: "GitHub",
    url: "https://github.com/BeingMarsa",
    icon: (
      <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12c0 4.65 3.01 8.59 7.18 9.98.52.1.71-.23.71-.5 0-.25-.01-1.08-.01-1.96-2.92.63-3.54-1.24-3.54-1.24-.48-1.21-1.17-1.53-1.17-1.53-.95-.65.07-.64.07-.64 1.06.07 1.61 1.09 1.61 1.09.94 1.61 2.46 1.14 3.06.87.09-.68.37-1.14.67-1.4-2.33-.27-4.78-1.17-4.78-5.18 0-1.14.41-2.08 1.08-2.81-.11-.27-.47-1.33.1-2.77 0 0 .88-.28 2.89 1.07a10.1 10.1 0 0 1 2.63-.35c.89 0 1.79.12 2.63.35 2.01-1.35 2.89-1.07 2.89-1.07.57 1.44.21 2.5.1 2.77.67.73 1.08 1.67 1.08 2.81 0 4.02-2.46 4.91-4.8 5.17.38.32.71.97.71 1.95 0 1.41-.01 2.54-.01 2.89 0 .28.19.61.72.5A10.51 10.51 0 0 0 22.5 12C22.5 6.2 17.8 1.5 12 1.5z" />
      </svg>
    ),
  },
  {
    id: "x",
    label: "X (Twitter)",
    url: "https://x.com/BeingMarsa",
    icon: (
      <svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  {
    id: "instagram",
    label: "Instagram",
    url: "https://www.instagram.com/BeingMarsa",
    icon: (
      <svg
        width="11"
        height="11"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
        <circle cx="12" cy="12" r="4.2" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    id: "youtube",
    label: "YouTube",
    url: "https://www.youtube.com/@BeingMarsa",
    icon: (
      <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
      </svg>
    ),
  },
  {
    id: "figma",
    label: "Figma",
    url: "https://www.figma.com/@BeingMarsa",
    icon: (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M9 2.5h3v6H9a3 3 0 0 1 0-6z" opacity="0.9" />
        <path d="M12 2.5h3a3 3 0 0 1 0 6h-3v-6z" opacity="0.72" />
        <path d="M9 8.5h3v6H9a3 3 0 0 1 0-6z" opacity="0.82" />
        <circle cx="15" cy="11.5" r="3" opacity="0.95" />
        <path d="M9 14.5h3v3a3 3 0 1 1-3-3z" opacity="0.88" />
      </svg>
    ),
  },
];

export const DeveloperCredit: React.FC = () => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopyHandle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(DEV_HANDLE);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1400);
    } catch {
      // ignore clipboard write errors
    }
  };

  const handleOpenPlatform = (e: React.MouseEvent, url: string) => {
    e.stopPropagation();
    invoke("open_external_url", { url }).catch(() => {});
  };

  return (
    <div className="settings-footer" data-no-drag="true">
      <div className="credit-label-group">
        <span>Dev</span>
        <button
          type="button"
          className="credit-handle-btn"
          title="Click to copy @BeingMarsa"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={handleCopyHandle}
        >
          <span>{DEV_HANDLE}</span>
          {copied && <Check size={9.5} color="#4ade80" strokeWidth={3} />}
        </button>
      </div>

      <div className="credit-socials">
        {SOCIAL_PLATFORMS.map((platform) => (
          <button
            key={platform.id}
            type="button"
            className="credit-social-btn"
            aria-label={`${platform.label} (${DEV_HANDLE})`}
            title={`${platform.label} · ${DEV_HANDLE}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => handleOpenPlatform(e, platform.url)}
          >
            {platform.icon}
          </button>
        ))}
      </div>
    </div>
  );
};

export default DeveloperCredit;
