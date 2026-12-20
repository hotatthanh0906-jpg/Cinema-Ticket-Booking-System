import { Button } from '@/components/ui/button';

export default function RouteErrorPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">
        Không thể tải trang
      </h1>
      <p role="alert" className="text-muted-foreground">
        Đã xảy ra lỗi. Vui lòng thử tải lại trang.
      </p>
      <Button asChild className="w-fit">
        <a href="/">Tải lại trang chủ</a>
      </Button>
    </main>
  );
}