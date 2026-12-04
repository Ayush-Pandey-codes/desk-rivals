"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense } from "react";
import { AppProvider, Button, Card, Nav, Spinner } from "@/components/shell";
import { MainMenu } from "@/components/views/MainMenu";
import { PlaySetup } from "@/components/views/PlaySetup";
import { OnlineLobby } from "@/components/views/OnlineLobby";
import { PensView } from "@/components/views/PensView";
import { CompeteView } from "@/components/views/CompeteView";
import { SocialView } from "@/components/views/SocialView";
import { AuthView, ProfileView, SettingsView } from "@/components/views/AccountView";
import { MatchView } from "@/components/views/MatchView";
import { CampaignView } from "@/components/views/CampaignView";
import { TournamentView } from "@/components/views/TournamentView";

const fallback = (
  <div className="grid min-h-[60vh] place-items-center">
    <Spinner />
  </div>
);

/** Views that read the URL query string are wrapped in their own boundary. */
function Routed({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={fallback}>{children}</Suspense>;
}

function Router() {
  const params = useParams<{ view?: string[] }>();
  const view = params?.view ?? [];
  const [section, id] = view;

  let content: React.ReactNode;
  switch (section) {
    case undefined:
      content = <MainMenu />;
      break;
    case "play":
      content = (
        <Routed>
          <PlaySetup />
        </Routed>
      );
      break;
    case "online":
      content = (
        <Routed>
          <OnlineLobby />
        </Routed>
      );
      break;
    case "pens":
      content = (
        <Routed>
          <PensView />
        </Routed>
      );
      break;
    case "compete":
      content = (
        <Routed>
          <CompeteView />
        </Routed>
      );
      break;
    case "social":
      content = <SocialView />;
      break;
    case "profile":
      content = (
        <Routed>
          <ProfileView />
        </Routed>
      );
      break;
    case "settings":
      content = <SettingsView />;
      break;
    case "auth":
      content = <AuthView />;
      break;
    case "match":
      content = id ? <MatchView key={id} id={id} /> : <MainMenu />;
      break;
    case "campaign":
      content = <CampaignView />;
      break;
    case "tournament":
      content = <TournamentView />;
      break;
    default:
      content = (
        <div className="mx-auto max-w-md px-4 pt-20">
          <Card className="p-6 text-center">
            <h1 className="font-display text-xl font-bold text-ink">Page not found</h1>
            <p className="mt-2 text-sm text-muted">That desk does not exist.</p>
            <Link href="/" className="mt-4 inline-block">
              <Button>Back to menu</Button>
            </Link>
          </Card>
        </div>
      );
  }

  return (
    <>
      <Nav />
      {content}
    </>
  );
}

export default function Page() {
  return (
    <AppProvider>
      <Router />
    </AppProvider>
  );
}
