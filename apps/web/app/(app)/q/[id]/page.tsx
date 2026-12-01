import { ThreadView } from "@/components/thread/ThreadView";

export default async function QuickChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ThreadView key={`q-${id}`} projectId={id} kind="quick" />;
}
