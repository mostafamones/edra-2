import { useEffect, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { SheetHost, ThemeProvider, useTheme } from "./design/index.ts";
import { nativePushPermission, usePushPermission } from "./features/settings/pushPermission.ts";
import { RootNavigator } from "./navigation/RootNavigator.tsx";
import { ServicesProvider, appServices, useModel, useServices } from "./services.tsx";

function AccountRuntimeSync() {
  const { session, account, preferences, searchHistory, pushDevices } = useServices();
  const { scope } = useModel(session);
  const { value: prefs } = useModel(preferences);
  const { setPreference } = useTheme();
  const [pushAdapter] = useState(() => nativePushPermission());
  const push = usePushPermission(pushAdapter);

  useEffect(() => {
    setPreference(prefs.appearance);
  }, [prefs.appearance, setPreference]);

  useEffect(() => {
    if (!scope || !scope.isActive) return;
    void pushDevices.sync(scope, push.status, prefs);
    return pushDevices.listenForTokenRefresh(scope, push.status, prefs);
  }, [
    scope,
    pushDevices,
    push.status,
    prefs.pushClasses,
    prefs.pushAssignments,
    prefs.pushExams,
    prefs.pushAnnouncements,
  ]);

  useEffect(() => {
    if (!scope || !scope.isActive) return;
    let active = true;
    void preferences.loadFor(scope);
    void searchHistory.loadFor(scope);
    if (account) {
      void account.read({ scope }).then((res) => {
        if (active && scope.isActive && res.ok) {
          preferences.applyServer(scope, res.value.preferences);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [scope, account, preferences, searchHistory]);

  return null;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ServicesProvider services={appServices()}>
        <ThemeProvider>
          <AccountRuntimeSync />
          <SheetHost>
            <RootNavigator />
          </SheetHost>
        </ThemeProvider>
      </ServicesProvider>
    </SafeAreaProvider>
  );
}
