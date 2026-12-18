import { defineEventHandler } from "h3";

import { startMobileStudioAuth } from "../../studio-auth/flow.js";

export default defineEventHandler((event) => startMobileStudioAuth(event));
