import { defineEventHandler } from "h3";

import { startStudioAuth } from "../../studio-auth/flow.js";

export default defineEventHandler((event) => startStudioAuth(event));
