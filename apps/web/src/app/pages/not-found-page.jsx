import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function Component() {
  return (
    <section className="space-y-4">
      <p className="text-sm font-semibold text-muted-foreground">
        Lỗi 404
      </p>
      <h1 className="text-3xl font-bold tracking-tight">
        Không tìm thấy trang
      </h1>
      <p className="text-muted-foreground">
        Đường dẫn không tồn tại hoặc đã được thay đổi.
      </p>
      <Button asChild>
        <Link to="/">Về trang chủ</Link>
      </Button>
    </section>
  );
}