import { useEffect } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AppNav, reportLocation, useChatCommands, useHostNavigate, type AppNavGroup } from "@clawnify/app/client";
import { ReturnsQueue } from "./components/returns-queue";
import { ReturnDetail } from "./components/return-detail";
import { PolicyPage } from "./components/policy-page";
import { PortalPreviewPage } from "./components/portal-preview-page";
import { AnalyticsPage, SettingsPage } from "./components/analytics-settings";

const NAV_GROUPS: AppNavGroup[] = [
  {
    items: [
      { id: "returns", label: "Returns", icon: "inbox", href: "/", home: true, color: "blue" },
      { id: "policy", label: "Policy & Rules", icon: "clipboard-list", href: "/policy", color: "violet" },
      { id: "portal", label: "Shopper Portal", icon: "globe", href: "/portal-preview", color: "green" },
      { id: "analytics", label: "Analytics", icon: "bar-chart-3", href: "/analytics", color: "amber" },
      { id: "settings", label: "Settings", icon: "settings", href: "/settings", color: "orange" },
    ],
  },
];

function activeSection(pathname: string): string {
  const seg = pathname.split("/")[1];
  if (seg === "policy") return "policy";
  if (seg === "portal-preview") return "portal";
  if (seg === "analytics") return "analytics";
  if (seg === "settings") return "settings";
  return "returns";
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    reportLocation(location.pathname + location.search);
  }, [location.pathname, location.search]);

  useHostNavigate((path) => {
    navigate(path);
  });

  useChatCommands([
    {
      id: "triage-queue",
      label: "Triage pending returns",
      description: "Summarize returns waiting for human sign-off or fraud review",
      icon: "inbox",
      color: "blue",
      prompt:
        "Call GET /api/returns?needs_approval=true and summarize each pending return, its policy hold reason, 90-day customer return count, and recommended next action.",
    },
    {
      id: "simulate-return",
      label: "Check return policy",
      description: "Test eligibility, fees, and store credit bonus for a customer order",
      icon: "clipboard-list",
      color: "violet",
      prompt:
        "Use POST /api/policy/simulate to evaluate whether a customer return qualifies for auto-approval, free shipping, store credit bonus, or keep-item.",
    },
  ]);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground md:flex-row">
      <AppNav
        title="OpenReturns"
        icon="package"
        groups={NAV_GROUPS}
        active={activeSection(location.pathname)}
        onNavigate={(item) => {
          if (item.href) navigate(item.href);
        }}
      />

      <main className="min-w-0 flex-1">
        <Routes>
          <Route path="/" element={<ReturnsQueue />} />
          <Route path="/returns/:id" element={<ReturnDetail />} />
          <Route path="/policy" element={<PolicyPage />} />
          <Route path="/portal-preview" element={<PortalPreviewPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
