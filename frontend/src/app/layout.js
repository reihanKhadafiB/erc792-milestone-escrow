import "./globals.css";

export const metadata = {
  title: "MilestoneEscrow ERC-792 dApp",
  description: "Escrow Jasa Digital Berbasis Milestone dengan Auto-Release Timelock dan Arbitrase ERC-792",
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body className="bg-slate-950 text-slate-100 antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
