import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/poppins/latin-500.css";
import "@fontsource/poppins/latin-600.css";
import "@fontsource/poppins/latin-700.css";
import "./index.css";
import { APP_ENV, claims } from "./shared/supabase";
import { Button, Empty, Spinner, ToastProvider } from "./shared/ui";
import { EnvBanner } from "./shared/EnvBanner";
import { AuthProvider, useAuth } from "./staff/auth/AuthContext";
import { SignIn } from "./staff/auth/SignIn";
import { Authenticator } from "./staff/auth/Authenticator";
import { ReverifyProvider } from "./staff/auth/Reverify";
import { IDLE_FLAG, IdleTimeout, closeIfIdle } from "./staff/auth/IdleTimeout";
import { Layout } from "./staff/Layout";
import { HomePage } from "./staff/pages/Home";

const Team = lazy(() => import("./staff/pages/Team"));
const Settings = lazy(() => import("./staff/settings/SettingsPage"));
const Leads = lazy(() => import("./staff/leads/LeadsPage"));
const LeadDetail = lazy(() => import("./staff/leads/LeadDetail"));
const Customers = lazy(() => import("./staff/customers/CustomersPage"));
const Customer = lazy(() => import("./staff/customers/CustomerPage"));
const Enquiries = lazy(() => import("./staff/leads/EnquiriesPage"));
const Approvals = lazy(() => import("./staff/approvals/ApprovalsPage"));
const NewProposal = lazy(() => import("./staff/proposals/NewProposalPage"));
const Proposal = lazy(() => import("./staff/proposals/ProposalPage"));
const ProposalPrint = lazy(() => import("./staff/proposals/PrintPage"));
const Portal = lazy(() => import("./portal/Portal"));

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: true } } });

/**
 * One app, two front doors: onboard.pulsebay.in is the client portal, everything else is the staff app.
 * On dev and staging, /portal opens the portal too, so it can be tried without a second domain.
 */
const isPortal = location.hostname.startsWith("onboard.") || (APP_ENV !== "production" && location.pathname.startsWith("/portal"));

function Blocked({ title, text }: { title: string; text: string }) {
  const { signOut } = useAuth();
  return <div className="min-h-screen flex items-center justify-center"><Empty title={title} action={<Button variant="outline" onClick={signOut}>Sign out</Button>}>{text}</Empty></div>;
}

function StaffGate() {
  const { session, loading, me, meLoading } = useAuth();
  const [idleNote, setIdleNote] = useState(false);
  useEffect(() => {
    if (!session) { try { setIdleNote(sessionStorage.getItem(IDLE_FLAG) === "1"); } catch { /* ignore */ } }
    else { try { sessionStorage.removeItem(IDLE_FLAG); } catch { /* ignore */ } }
  }, [session]);

  if (loading) return <Spinner label="Loading…" />;
  if (!session) return <>
    {idleNote && <p className="bg-[#FBF1DC] text-amber text-sm text-center py-2">You were signed out after an hour without activity.</p>}
    <SignIn />
  </>;
  if (meLoading || !me) return <Spinner label="Checking your account…" />;
  if (!me.known) return <Blocked title="No Command Centre account" text="This sign-in isn't linked to a Command Centre account. Ask Sankar or Raja to invite you." />;
  if (me.status === "disabled") return <Blocked title="Your access is turned off" text="Ask Sankar or Raja if you think this is a mistake." />;
  if (claims(session.access_token)?.aal !== "aal2") return <Authenticator />;

  return (
    <ReverifyProvider>
      <IdleTimeout />
      <Suspense fallback={<Spinner />}>
        <Routes>
          {/* The printable page (ux §10.2): signed in, outside Layout, so no app navigation */}
          <Route path="proposals/:id/versions/:n/print" element={<ProposalPrint />} />
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="team" element={<Team />} />
            <Route path="leads" element={<Leads />} />
            <Route path="leads/:id" element={<LeadDetail />} />
            <Route path="leads/:id/proposals/new" element={<NewProposal />} />
            <Route path="proposals/:id" element={<Proposal />} />
            <Route path="proposals/:id/versions/:n" element={<Proposal />} />
            <Route path="customers" element={<Customers />} />
            <Route path="customers/:id" element={<Customer />} />
            <Route path="enquiries" element={<Enquiries />} />
            <Route path="approvals" element={<Approvals />} />
            <Route path="settings" element={<Settings />} />
            <Route path="settings/:tab" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </ReverifyProvider>
  );
}

function App() {
  const [ready, setReady] = useState(isPortal);
  useEffect(() => { if (!isPortal) closeIfIdle().finally(() => setReady(true)); }, []);
  if (isPortal) return <Suspense fallback={<Spinner />}><Portal /></Suspense>;
  if (!ready) return <Spinner />;
  return (
    <AuthProvider>
      <EnvBanner />
      <StaffGate />
    </AuthProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <BrowserRouter><App /></BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
