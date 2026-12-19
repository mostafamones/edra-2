import { registerRootComponent } from "expo";

import App from "./src/App";

// Keep the development tools overlay clear of the account button. The dev menu remains available by gesture.
if (__DEV__) require("expo-dev-client").setToolsButtonVisible(false);

registerRootComponent(App);
