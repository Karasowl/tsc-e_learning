/** Cómo se ve la constancia y quién la firma. */
import { Grid } from "@/ui";
import { Signatories } from "./Signatories";
import { Templates } from "./Templates";

export const Design = () => (
  <Grid min={440} gap={6}>
    <Templates />
    <Signatories />
  </Grid>
);
