import { ThreadView } from "@/components/thread/ThreadView";

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ThreadView key={id} threadId={id} />;
}
