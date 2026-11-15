import { ThreadView } from "@/components/thread/ThreadView";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ThreadView key={`p-${id}`} projectId={id} />;
}
