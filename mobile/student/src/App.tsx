import { SafeAreaProvider } from "react-native-safe-area-context";

import { SheetHost, ThemeProvider } from "./design/index.ts";
import { RootNavigator } from "./navigation/RootNavigator.tsx";
import { ServicesProvider, appServices } from "./services.tsx";

export default function App() {
  return (
    <SafeAreaProvider>
      <ServicesProvider services={appServices()}>
        <ThemeProvider>
          <SheetHost>
            <RootNavigator />
          </SheetHost>
        </ThemeProvider>
      </ServicesProvider>
    </SafeAreaProvider>
  );
}
