import { defineEventHandler } from "h3";

import { localDevSignIn } from "../../studio-auth/flow.js";

export default defineEventHandler((event) => localDevSignIn(event));
