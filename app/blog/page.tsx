import type { Metadata } from "next";
import { getMediumPosts } from "@/lib/medium";
import CommonConfig from "@/app/config/CommonConfig";
import Breadcrumb from "@/app/components/Breadcrumb/Breadcrumb";
import BlogList from "./BlogList";
import "./style.scss";

export const metadata: Metadata = {
  title: "Blog",
  description: `Essays by ${CommonConfig.name} on cloud infrastructure in China, AI agents, developer tooling, and building high-performance web apps.`,
  alternates: { canonical: "/blog" },
};

// Fully static at build: the committed snapshot is baked into each deployment,
// and new posts land via git push → rebuild (the Medium refresh workflow),
// never via ISR. The former revalidate = 43200 was vestigial — a re-render
// could only reproduce identical HTML and reopened the cold-render 500 path
// (issue #2).

export default async function Page() {
  const posts = await getMediumPosts();

  return (
    <section className="blog-section">
      <Breadcrumb />
      <h1 className="font-semibold text-2xl mb-8 tracking-tighter">My Blog</h1>
      <BlogList posts={posts} />
    </section>
  );
}
