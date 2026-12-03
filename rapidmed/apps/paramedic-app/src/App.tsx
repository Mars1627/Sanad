import type { LoginResponse } from '@rapidmed/contracts';
import { useState } from 'react';
import { Home } from './screens/Home.js';
import { SignIn } from './screens/SignIn.js';

/** The paramedic app: sign in (US-01), then the crew's home screen. */
export function App() {
  const [session, setSession] = useState<LoginResponse | null>(null);
  if (!session) return <SignIn onSignedIn={setSession} />;
  return <Home session={session} onSignOut={() => setSession(null)} />;
}
