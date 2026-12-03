import { getLatestMagazine, getMagazinePosts } from "@/lib/wordpress";
import LatestMagazine from "./LatestMagazine";

export default async function MagazineFeedFeature({ latest = false }: { latest?: boolean }) {
  const issue = latest ? await getLatestMagazine() : (await getMagazinePosts())[0];
  return <LatestMagazine issue={issue} />;
}
