"use client";

import { lazy, Suspense } from "react";
import type { RichEditorProps } from "./rich-editor";
import { Bones } from "./states";

const Editor = lazy(() => import("./rich-editor"));

export const RichEditor = (props: RichEditorProps) => (
  <Suspense fallback={<Bones rows={1} height={320} />}>
    <Editor {...props} />
  </Suspense>
);
