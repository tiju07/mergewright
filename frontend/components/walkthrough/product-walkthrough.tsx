"use client";

import { Walkthrough } from "@/design-system";

import { SCENES } from "./scenes";

export function ProductWalkthrough() {
  return <Walkthrough scenes={SCENES} url="mergewright.pages.dev/app" />;
}
