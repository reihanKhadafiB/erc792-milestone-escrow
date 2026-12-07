import "./globals.css";

export const metadata = {
  title: "Milestone — Digital Work Escrow",
  description: "Escrow jasa digital berbasis milestone dengan pencatatan transparan di blockchain.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
