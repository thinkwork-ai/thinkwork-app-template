import { defineEventHandler } from "h3";

import { finishStudioAuth } from "../../studio-auth/flow.js";

export default defineEventHandler((event) => finishStudioAuth(event));
