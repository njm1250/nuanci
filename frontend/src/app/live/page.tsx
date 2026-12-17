import { LiveCreate } from "@/features/live/live-create";
import { PageShell } from "@/features/site/page-shell";

export default function LivePage() {
  return (
    <PageShell title="라이브">
      <LiveCreate />
    </PageShell>
  );
}
