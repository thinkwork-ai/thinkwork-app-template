import { defineEventHandler } from "h3";

import { exchangeMobileStudioAuth } from "../../studio-auth/flow.js";

export default defineEventHandler((event) => exchangeMobileStudioAuth(event));
