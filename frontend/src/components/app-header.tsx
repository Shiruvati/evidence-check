"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";

function BrandMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 22 22"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0 text-[#18191B]"
    >
      <path
        d="M11 3.5V18.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle
        cx="6.8"
        cy="13.5"
        r="3.8"
        stroke="currentColor"
        strokeWidth="2.1"
      />
      <path
        d="M16.5 3.5V18.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

const NAV_ITEMS = [
  { href: "/", label: "Review" },
  { href: "/evaluations", label: "Evaluations" },
] as const;

export function AppHeader() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex max-w-[1080px] flex-wrap items-center justify-between gap-x-4 px-5 sm:h-[56px] sm:flex-nowrap sm:px-6 lg:px-8">
        <div className="flex w-full items-center justify-between py-2.5 sm:h-full sm:w-auto sm:justify-start sm:gap-7 sm:py-0">
          <Link
            href="/"
            className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.025em] text-[#18191B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] focus-visible:ring-offset-2 rounded-sm shrink-0"
          >
            <BrandMark />
            <span>Evidence Check</span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden sm:flex h-full items-center gap-1"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative inline-flex h-full items-center px-3 text-[13.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] focus-visible:ring-inset",
                    isActive
                      ? "font-medium text-[#18191B]"
                      : "text-[#7D828C] hover:text-[#18191B]"
                  )}
                >
                  <span>{item.label}</span>
                  {isActive && (
                    <span
                      className="absolute inset-x-3 bottom-0 h-[1.5px] rounded-full bg-[#1E9E63]"
                      aria-hidden="true"
                    />
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Persistent quiet top-right text on mobile */}
          <span
            className="inline-flex sm:hidden items-center text-[12px] font-normal text-[#7D828C] select-none shrink-0"
            title="Independent prototype using fictional synthetic fixtures"
          >
            Synthetic data
          </span>
        </div>

        {/* Mobile second-row nav — zero overlap */}
        <nav
          aria-label="Primary mobile"
          className="flex sm:hidden w-full items-center gap-5 border-t border-[#F0F1F4]"
        >
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={`mobile-${item.href}`}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-[40px] items-center px-0.5 text-[13.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                  isActive
                    ? "font-medium text-[#18191B]"
                    : "text-[#7D828C] hover:text-[#18191B]"
                )}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-[#1E9E63]"
                    aria-hidden="true"
                  />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="hidden sm:flex items-center shrink-0">
          <span
            className="text-[13px] font-normal text-[#7D828C] select-none"
            title="Independent prototype using fictional synthetic fixtures"
          >
            Synthetic data
          </span>
        </div>
      </div>
    </header>
  );
}
