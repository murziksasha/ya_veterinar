import { isLocale } from "@vetsync/shared";
import { notFound } from "next/navigation";
import { pageMeta } from "@/lib/meta";
import { BookForm } from "./book-form";

export const generateMetadata = pageMeta("book");

export default async function BookPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  return <BookForm locale={locale} slug={slug} />;
}
