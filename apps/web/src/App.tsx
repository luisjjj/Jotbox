import { Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { Analytics } from "@vercel/analytics/react";
import { AuthProvider } from "@/auth/AuthProvider";
import { RequireAuth } from "@/auth/RequireAuth";
import { RoleGate } from "@/auth/RoleGate";
import { AppShell } from "@/components/AppShell";
import { CloudSync } from "@/components/CloudSync";
import { EngineProvider } from "@/engine/SessionEngine";
import AccountPage from "@/pages/Account";
import Auth from "@/pages/Auth";
import EnterpriseOnboarding from "@/pages/EnterpriseOnboarding";
import FloatPage from "@/pages/FloatPage";
import ForgotPassword from "@/pages/ForgotPassword";
import Home from "@/pages/Home";
import Landing from "@/pages/Landing";
import { PrivacyPolicy, RefundPolicy, TermsAndConditions } from "@/pages/Legal";
import Library from "@/pages/Library";
import Listen from "@/pages/Listen";
import MemoryPage from "@/pages/Memory";
import NotFound from "@/pages/NotFound";
import Partner from "@/pages/Partner";
import ReferralRedirect from "@/pages/ReferralRedirect";
import ResetPassword from "@/pages/ResetPassword";
import SessionPage from "@/pages/SessionPage";
import SharedPage from "@/pages/SharedPage";
import Settings from "@/pages/Settings";
import Study from "@/pages/Study";
import Team from "@/pages/Team";
import Welcome from "@/pages/Welcome";
import { isDesktop } from "@/lib/desktop";

export default function App() {
  return (
    <AuthProvider>
      <EngineProvider>
        <CloudSync />
        <Toaster
          position="top-center"
          toastOptions={{
            style: {
              background: "var(--raised)",
              color: "var(--ink)",
              border: "1px solid var(--line)",
              borderRadius: "12px",
              fontSize: "15px",
              boxShadow: "var(--shadow-md)",
            },
            success: {
              iconTheme: { primary: "var(--accent)", secondary: "var(--accent-ink)" },
            },
            error: {
              iconTheme: { primary: "var(--rec)", secondary: "#fff8f6" },
            },
          }}
        />
        <Analytics />
        <Routes>
          <Route path="/" element={isDesktop() ? <Navigate to="/app" replace /> : <Landing />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/enterprise/onboarding/:token" element={<EnterpriseOnboarding />} />
          <Route path="/team" element={<Team />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsAndConditions />} />
          <Route path="/refunds" element={<RefundPolicy />} />
          <Route path="/s/:token" element={<SharedPage />} />
          <Route path="/r/:code" element={<ReferralRedirect />} />
          <Route path="/partner/:token" element={<Partner />} />
          <Route
            path="/welcome"
            element={
              <RequireAuth>
                <Welcome />
              </RequireAuth>
            }
          />
          <Route
            element={
              <RequireAuth>
                <RoleGate>
                  <AppShell />
                </RoleGate>
              </RequireAuth>
            }
          >
            <Route path="app" element={<Home />} />
            <Route path="listen" element={<Listen />} />
            <Route path="library" element={<Library />} />
            <Route path="memory" element={<MemoryPage />} />
            <Route path="study" element={<Study />} />
            <Route path="session/:id" element={<SessionPage />} />
            <Route path="float" element={<FloatPage />} />
            <Route path="settings" element={<Settings />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </EngineProvider>
    </AuthProvider>
  );
}
