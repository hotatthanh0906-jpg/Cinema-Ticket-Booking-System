import RequireRole from './require-role';

export default function RequireCustomer() {
  return (
    <RequireRole roles={['customer']} deniedMessage="Trang này dành cho tài khoản khách hàng." />
  );
}
