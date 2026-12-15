import { signInLandingLoader } from "@agent-native/core/client/sign-in-landing";
import { getAppConfig, resolveAppHomePath } from "@agent-native/core/server";

import HomeRoute from "./home";

export function loader() {
  const config = getAppConfig();
  return signInLandingLoader(resolveAppHomePath(config.app, config.workspace));
}

export default HomeRoute;
