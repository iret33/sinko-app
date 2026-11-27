// The way from "the app is opened" to "signed in", and the terms of use agreed: one screen for each phase of the connection's gate
// (src/state/connection.ts). Signed in, the tabs take over (app/(tabs)/), and they send the app back here when the session ends.
import { Redirect } from 'expo-router';

import { useStore } from '../src/state/hooks';
import { connection } from '../src/state/app';
import { Checking, Claim, FindBox, SignIn, Starting, Terms, Unreachable, Waiting } from '../src/screens';

export default function Index() {
  const gate = useStore(connection.gate);
  switch (gate.phase) {
    case 'starting': return <Starting />;
    case 'find': return <FindBox />;
    case 'checking': return <Checking />;
    case 'unreachable': return <Unreachable message={gate.message} />;
    case 'claim': return <Claim />;
    case 'notInstalled': return <Waiting since={gate.since} checkedAt={gate.checkedAt} />;
    case 'signIn': return <SignIn note={gate.note} totp={gate.totp} />;
    case 'terms': return <Terms />;
    case 'ready': return <Redirect href="/home" />;
  }
}
