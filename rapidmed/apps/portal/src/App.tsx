import type { LoginResponse } from '@rapidmed/contracts';
import { useState } from 'react';
import { Home } from './screens/Home.js';
import { SignIn } from './screens/SignIn.js';

/** The web portal for hospital coordinators and dispatch supervisors. */
export function App() {
  const [session, setSession] = useState<LoginResponse | null>(null);
  if (!session) return <SignIn onSignedIn={setSession} />;
  return <Home session={session} onSignOut={() => setSession(null)} />;
}
