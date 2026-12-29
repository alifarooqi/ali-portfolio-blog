import { notFound } from "next/navigation";
import { formatDate } from "app/blog/utils";
import { baseUrl } from "app/sitemap";
import { getMediumPost, getMediumPosts } from "@/lib/medium";
import { sanitizeMediumHtml } from "@/lib/sanitize";
import Breadcrumb from "@/app/components/Breadcrumb/Breadcrumb";
import AboutWriter from "@/app/components/AboutWriter";
import CommonConfig from "@/app/config/CommonConfig";
import { postAccentSlot } from "../blogAccent";
import BlogNebulaAccent from "../BlogNebulaAccent";
import "./style.scss";

// Fully static at build: generateStaticParams covers every snapshot slug, and
// the snapshot is baked into each deployment — new posts land via git push →
// rebuild (the Medium refresh workflow), never via ISR (the former
// revalidate = 43200 was vestigial; see app/blog/page.tsx). dynamicParams =
// false serves a static 404 for unknown slugs instead of an on-demand render,
// so no runtime render path exists at all.
export const dynamicParams = false;

export async function generateStaticParams() {
  const posts = await getMediumPosts();
  return posts.map((post) => ({ slug: post.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const post = await getMediumPost(slug);
  if (!post) {
    return;
  }

  // Derive commonly used metadata values from the fetched post
  const title = post.title ?? `Blog | ${CommonConfig.name}`;
  const description = post.subtitle;
  const publishedTime = post.date;

  const ogImage = post.image ?? `/og?title=${encodeURIComponent(title)}`;

  return {
    title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      title,
      description,
      type: "article",
      publishedTime,
      url: `${baseUrl}/blog/${post.slug}`,
      images: [
        {
          url: ogImage,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
  };
}

async function Blog({ params }: Props) {
  const { slug } = await params;
  const post = await getMediumPost(slug);

  if (!post) {
    notFound();
  }

  const postUrl = `${baseUrl}/blog/${post.slug}`;
  const postImage = post.image
    ? new URL(post.image, baseUrl).toString()
    : `${baseUrl}/og?title=${encodeURIComponent(post.title ?? `Blog | ${CommonConfig.name}`)}`;
  const personId = `${baseUrl}/#person`;

  return (
    <section className="blog-post-section" data-accent-slot={postAccentSlot(post.slug ?? slug)}>
      <BlogNebulaAccent initialSlot={postAccentSlot(post.slug ?? slug)} />
      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            mainEntityOfPage: { "@type": "WebPage", "@id": postUrl },
            headline: post.title,
            datePublished: post.date,
            dateModified: post.date,
            description: post.subtitle,
            image: [postImage],
            url: postUrl,
            inLanguage: "en",
            author: {
              "@type": "Person",
              "@id": personId,
              name: CommonConfig.name,
              url: baseUrl,
            },
            publisher: {
              "@type": "Person",
              "@id": personId,
              name: CommonConfig.name,
              url: baseUrl,
            },
            isPartOf: {
              "@type": "Blog",
              "@id": `${baseUrl}/blog`,
              name: `${CommonConfig.name} Blog`,
            },
          }),
        }}
      />
      <div className="blog-post__shell max-w-3xl mx-auto py-12 px-4">
        <Breadcrumb />
        <div className="blog-post__surface">
          <h1 className="title font-bold text-4xl tracking-tighter">{post.title}</h1>
          <div className="flex justify-between items-center mt-2 mb-8 text-sm">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              {formatDate(post.date, true)}
            </p>
          </div>
          <article
            className="medium-content prose max-w-none"
            dangerouslySetInnerHTML={{ __html: sanitizeMediumHtml(post.content ?? "") }}
          />
          <AboutWriter link={post.link} />
        </div>
      </div>
    </section>
  );
}

export default Blog;
