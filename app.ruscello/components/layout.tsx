type Props = {
  children: React.ReactNode;
};

const Layout = ({ children }: Props) => (
  <div className="min-h-screen">
    <main>{children}</main>
  </div>
);

export default Layout;
