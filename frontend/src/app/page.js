"use client";

import { useEffect, useState } from "react";
import { ethers } from "ethers";
import {
  assertExpectedChain,
  connectWallet,
  DEFAULT_ARBITRATOR_ADDRESS,
  DEFAULT_ESCROW_ADDRESS,
  getArbitratorContract,
  getEscrowContract,
  RULING_LABELS,
  STATUS_LABELS,
} from "../lib/ethers";
import { getIPFSGatewayUrl, uploadToLocalIPFS } from "../lib/ipfs";

export default function HomePage() {
  // Wallet & Contract Config
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState(null);
  const [escrowAddress, setEscrowAddress] = useState(DEFAULT_ESCROW_ADDRESS);
  const [arbitratorAddress, setArbitratorAddress] = useState(DEFAULT_ARBITRATOR_ADDRESS);

  // Feedback / Logs
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);

  // Create Project Form
  const [freelancerInput, setFreelancerInput] = useState("");
  const [newMilestones, setNewMilestones] = useState([
    { amountEth: "0.01", criteriaCid: "", deadlineMinutes: "60", reviewTimeoutSeconds: "120" },
  ]);

  // Project Inspector
  const [projectIdInput, setProjectIdInput] = useState("0");
  const [projectData, setProjectData] = useState(null);
  const [milestonesData, setMilestonesData] = useState([]);
  const [arbitrationCostWei, setArbitrationCostWei] = useState(0n);

  // Per-milestone preview CID & ruling selection
  const [previewCids, setPreviewCids] = useState({});
  const [evidenceCids, setEvidenceCids] = useState({});
  const [rulingChoices, setRulingChoices] = useState({});
  const [activeFlow, setActiveFlow] = useState("client");
  const [demoPlaying, setDemoPlaying] = useState(true);

  const flowModes = {
    client: {
      label: "Client", title: "Kunci dana", sub: "Dana masuk ke escrow sebelum pekerjaan dimulai.", amount: "0.03", accent: "Dana aman", stage: 1,
    },
    freelancer: {
      label: "Freelancer", title: "Kirim hasil", sub: "Preview kerja tercatat dan siap untuk ditinjau client.", amount: "0.03", accent: "Hasil terkirim", stage: 2,
    },
    arbitrator: {
      label: "Arbitrator", title: "Putus sengketa", sub: "Bukti kedua pihak tersedia untuk putusan yang dapat diverifikasi.", amount: "0.03", accent: "Bukti tercatat", stage: 3,
    },
  };
  const activeFlowData = flowModes[activeFlow];

  useEffect(() => {
    if (!demoPlaying) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDemoPlaying(false);
      return;
    }
    const sequence = ["client", "freelancer", "arbitrator"];
    const timer = window.setInterval(() => {
      setActiveFlow((current) => {
        const currentIndex = sequence.indexOf(current);
        return sequence[(currentIndex + 1) % sequence.length];
      });
    }, 2400);
    return () => window.clearInterval(timer);
  }, [demoPlaying]);

  useEffect(() => {
    const root = document.documentElement;
    const selector = [
      ".hero-copy", ".hero-art", ".feature-heading", ".feature-card",
      ".process-intro", ".process-steps li", ".workspace-intro", ".overview-card",
      ".contract-settings", "#create-project .section-heading", "#create-project form",
      "#project-manager .section-heading", "#project-manager > .flex:first-child > .flex",
      "#project-manager > .space-y-4", ".site-footer",
    ].join(",");
    const targets = [...document.querySelectorAll(selector)];
    if (!targets.length) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    targets.forEach((element) => {
      const siblingIndex = [...element.parentElement.children].indexOf(element);
      const motion = element.matches(".hero-art,.feature-card,.overview-card,.process-steps li") ? "lift" : "rise";
      element.dataset.motionReveal = motion;
      element.style.setProperty("--reveal-delay", `${Math.min(siblingIndex, 4) * 90}ms`);
    });
    root.classList.add("motion-ready");

    const reveal = (entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in-view");
        observer.unobserve(entry.target);
      });
    };
    if (!("IntersectionObserver" in window)) {
      targets.forEach((element) => element.classList.add("is-in-view"));
      return () => root.classList.remove("motion-ready");
    }
    const observer = new IntersectionObserver(reveal, { threshold: 0.12, rootMargin: "0px 0px -7% 0px" });
    targets.forEach((element) => observer.observe(element));
    return () => {
      observer.disconnect();
      root.classList.remove("motion-ready");
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const updateProgress = () => {
      const scrollable = root.scrollHeight - window.innerHeight;
      root.style.setProperty("--page-progress", scrollable > 0 ? String(window.scrollY / scrollable) : "0");
    };
    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);
    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.ethereum) return;
    const handleAccounts = (accounts) => setAccount(accounts[0] || "");
    const handleChain = () => window.location.reload();
    window.ethereum.on("accountsChanged", handleAccounts);
    window.ethereum.on("chainChanged", handleChain);
    return () => {
      window.ethereum.removeListener("accountsChanged", handleAccounts);
      window.ethereum.removeListener("chainChanged", handleChain);
    };
  }, []);

  async function handleConnect() {
    setErrorMsg("");
    try {
      const res = await connectWallet();
      setAccount(res.address);
      setChainId(res.chainId);
      setStatusMsg(`Terhubung ke ${res.address} (Chain ID: ${res.chainId})`);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function runTx(label, fn) {
    setErrorMsg("");
    setStatusMsg(`${label}... Mohon konfirmasi di MetaMask.`);
    setBusy(true);
    try {
      const tx = await fn();
      setStatusMsg(`Menunggu konfirmasi blok untuk tx: ${tx.hash}`);
      await tx.wait();
      setStatusMsg(`${label} berhasil! Tx: ${tx.hash}`);
      await loadProject();
    } catch (err) {
      setErrorMsg(err?.reason || err?.shortMessage || err?.message || "Transaksi gagal");
      setStatusMsg("");
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadCriteria(index, file) {
    if (!file) return;
    setErrorMsg("");
    setBusy(true);
    try {
      const cid = await uploadToLocalIPFS(file);
      const updated = [...newMilestones];
      updated[index].criteriaCid = cid;
      setNewMilestones(updated);
      setStatusMsg(`Kriteria Milestone #${index} diunggah ke IPFS: ${cid}`);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadPreview(milestoneId, file) {
    if (!file) return;
    setErrorMsg("");
    setBusy(true);
    try {
      const cid = await uploadToLocalIPFS(file);
      setPreviewCids((prev) => ({ ...prev, [milestoneId]: cid }));
      setStatusMsg(`Preview Milestone #${milestoneId} diunggah ke IPFS: ${cid}`);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadEvidence(milestoneId, file) {
    if (!file) return;
    setErrorMsg("");
    setBusy(true);
    try {
      const cid = await uploadToLocalIPFS(file);
      setEvidenceCids((prev) => ({ ...prev, [milestoneId]: cid }));
      setStatusMsg(`Bukti sengketa Milestone #${milestoneId} diunggah ke IPFS: ${cid}`);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateProject(e) {
    e.preventDefault();
    if (!account) return setErrorMsg("Hubungkan MetaMask terlebih dahulu.");

    const provider = new ethers.BrowserProvider(window.ethereum);
    await assertExpectedChain(provider);
    const signer = await provider.getSigner();
    const escrow = getEscrowContract(escrowAddress, signer);

    const nowSec = Math.floor(Date.now() / 1000);
    const formatted = newMilestones.map((m) => ({
      amount: ethers.parseEther(m.amountEth),
      criteriaCid: m.criteriaCid.trim(),
      deadline: BigInt(nowSec + Number(m.deadlineMinutes) * 60),
      reviewTimeout: BigInt(Number(m.reviewTimeoutSeconds)),
    }));

    await runTx("Membuat Proyek Escrow", async () => {
      const tx = await escrow.createProject(freelancerInput.trim(), arbitratorAddress.trim(), "0x", formatted);
      return tx;
    });
  }

  async function loadProject() {
    setErrorMsg("");
    if (typeof window === "undefined" || !window.ethereum) return;
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      await assertExpectedChain(provider);
      const escrow = getEscrowContract(escrowAddress, provider);
      const pid = BigInt(projectIdInput || "0");
      const p = await escrow.projects(pid);

      if (p.client === ethers.ZeroAddress) {
        setProjectData(null);
        setMilestonesData([]);
        setErrorMsg(`Proyek ID ${pid.toString()} belum ditemukan.`);
        return;
      }

      const arb = getArbitratorContract(p.arbitrator, provider);
      const cost = await arb.arbitrationCost(p.extraData);
      setArbitrationCostWei(cost);

      const count = Number(p.milestoneCount);
      const list = [];
      for (let i = 0; i < count; i++) {
        const m = await escrow.milestones(pid, i);
        const evidence = await escrow.disputeEvidence(pid, i);
        list.push({
          id: i,
          amount: m.amount,
          criteriaCid: m.criteriaCid,
          previewCid: m.previewCid,
          clientEvidenceCid: evidence.clientCid,
          freelancerEvidenceCid: evidence.freelancerCid,
          deadline: Number(m.deadline),
          reviewTimeout: Number(m.reviewTimeout),
          submittedAt: Number(m.submittedAt),
          defenseDeadline: Number(m.defenseDeadline),
          clientFee: m.clientFee,
          freelancerFee: m.freelancerFee,
          disputeId: Number(m.disputeId),
          disputeCreated: m.disputeCreated,
          status: Number(m.status),
        });
      }

      setProjectData({
        id: pid.toString(),
        client: p.client,
        freelancer: p.freelancer,
        arbitrator: p.arbitrator,
        milestoneCount: count,
      });
      setMilestonesData(list);
    } catch (err) {
      setErrorMsg(err?.shortMessage || err?.message || "Gagal memuat proyek");
    }
  }

  async function getSignerEscrow() {
    const provider = new ethers.BrowserProvider(window.ethereum);
    await assertExpectedChain(provider);
    const signer = await provider.getSigner();
    return getEscrowContract(escrowAddress, signer);
  }

  async function getSignerArbitrator() {
    const provider = new ethers.BrowserProvider(window.ethereum);
    await assertExpectedChain(provider);
    const signer = await provider.getSigner();
    return getArbitratorContract(projectData.arbitrator, signer);
  }

  const isClient = account && projectData && account.toLowerCase() === projectData.client.toLowerCase();
  const isFreelancer =
    account && projectData && account.toLowerCase() === projectData.freelancer.toLowerCase();

  return (
    <div className="app-shell">
      <main id="top" className="app-main">
      {/* Header */}
      <header className="topbar">
        <a className="brand-lockup" href="#top" aria-label="Milestone home"><span className="brand-mark">M</span><span><strong>milestone</strong></span></a>
        <nav className="top-nav" aria-label="Navigasi utama"><a href="#how-it-works">Cara kerja</a><a href="#create-project">Buat proyek</a><a href="#project-manager">Proyek saya</a></nav>
        <button
          onClick={handleConnect}
          className="wallet-button"
        >
          {account ? <><span className="wallet-indicator">●</span><strong>{account.slice(0, 6)}...{account.slice(-4)}</strong><span className="network-pill">{chainId === 11155111 ? "Sepolia" : `Chain ${chainId}`}</span></> : "Hubungkan wallet"}
        </button>
      </header>

      <section id="how-it-works" className="welcome-banner">
        <div className="hero-copy"><span className="banner-kicker"><i /> PEMBAYARAN DIGITAL, TERLINDUNGI</span><h1>Kerja bareng.<br /><em>Bayar dengan<br />pasti.</em></h1><p>Sepakati hasilnya, amankan dana di escrow, dan lepaskan pembayaran setiap milestone saat pekerjaan selesai.</p><a className="hero-link" href="#create-project">Mulai buat proyek <span>↗</span></a><div className="trust-row"><span><b>⌁</b> Kontrak pintar</span><span><b>◇</b> Berkas di IPFS</span><span><b>◌</b> Arbitrase ERC-792</span></div></div>
        <div className="hero-art" aria-label="Simulasi tahapan escrow">
          <div className="flow-switcher">
            <div role="tablist" aria-label="Pilih peran untuk melihat alur escrow">
              {Object.entries(flowModes).map(([id, mode]) => (
                <button key={id} type="button" role="tab" aria-selected={activeFlow === id}
                  onClick={() => { setActiveFlow(id); setDemoPlaying(false); }}
                  className={activeFlow === id ? "flow-tab active" : "flow-tab"}>
                  {mode.label}
                </button>
              ))}
            </div>
            <button type="button" className="demo-toggle"
              onClick={() => {
                if (demoPlaying) { setDemoPlaying(false); return; }
                setActiveFlow("client");
                setDemoPlaying(true);
              }}
              aria-pressed={demoPlaying}
              aria-label={demoPlaying ? "Jeda simulasi" : "Putar simulasi tahapan escrow"}>
              <span aria-hidden="true">{demoPlaying ? "Ⅱ" : "▶"}</span>
              {demoPlaying ? "Jeda" : "Putar alur"}
            </button>
          </div>
          <div className="art-contract" key={activeFlow} aria-live="polite">
            <div className="contract-top">
              <span className="contract-lock">⌑</span>
              <span><small>TAHAP {String(activeFlowData.stage).padStart(2, "0")} / 03</small><strong>{activeFlowData.title}</strong></span>
              <b><i /> Aktif</b>
            </div>
            <div className="contract-amount">{activeFlowData.amount} <small>ETH</small></div>
            <div className="contract-line" style={{ "--progress": `${(activeFlowData.stage / 3) * 100}%` }}>
              <span className={activeFlowData.stage >= 1 ? "filled" : ""} />
              <span className={activeFlowData.stage >= 2 ? "filled" : ""} />
              <span className={activeFlowData.stage >= 3 ? "filled" : ""} />
            </div>
            <div className="contract-steps">
              <div className={activeFlowData.stage > 1 ? "step done" : "step current"}>
                <i>{activeFlowData.stage > 1 ? "✓" : "1"}</i><span><b>Kesepakatan dikunci</b><small>Kriteria disepakati</small></span>
              </div>
              <div className={activeFlowData.stage > 2 ? "step done" : activeFlowData.stage === 2 ? "step current" : "step"}>
                <i>{activeFlowData.stage > 2 ? "✓" : "2"}</i><span><b>Hasil dikirim</b><small>Pratinjau tersimpan di IPFS</small></span>
              </div>
              <div className={activeFlowData.stage === 3 ? "step current" : "step"}>
                <i>3</i><span><b>Tinjau & cairkan</b><small>Atau lanjut ke penyelesaian sengketa</small></span>
              </div>
            </div>
            <div className="contract-caption"><span className="caption-spark">✦</span>
              <span><b>{activeFlowData.accent}</b>{activeFlowData.sub}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="feature-showcase" aria-labelledby="feature-title">
        <div className="feature-heading">
          <span className="section-kicker">DIBUAT UNTUK KERJA SAMA YANG JELAS</span>
          <h2 id="feature-title">Setiap tahap punya<br /><em>aturan yang jelas.</em></h2>
          <p>Sepakati ruang lingkup sebelum mulai. Dana, hasil kerja, dan persetujuan mengikuti milestone yang sama.</p>
        </div>
        <div className="feature-cards">
          <article className="feature-card feature-card-lime">
            <span className="feature-number">01 / PEMBAYARAN</span><span className="feature-icon" aria-hidden="true">↗</span>
            <h3>Dana per tahap</h3><p>Client mendanai milestone satu per satu. Dana cair setelah persetujuan atau melewati masa review, sesuai aturan kontrak.</p>
          </article>
          <article className="feature-card feature-card-blue">
            <span className="feature-number">02 / PROGRES</span><span className="feature-icon" aria-hidden="true">◷</span>
            <h3>Progres tercatat</h3><p>Kriteria, tenggat, dan CID hasil membentuk jejak kerja yang dapat diperiksa kedua pihak.</p>
          </article>
          <article className="feature-card feature-card-peach">
            <span className="feature-number">03 / SENGKETA</span><span className="feature-icon" aria-hidden="true">◇</span>
            <h3>Ada jalur sengketa</h3><p>Bukti dapat diajukan saat terjadi perselisihan, lalu arbitrator memberi putusan onchain.</p>
          </article>
        </div>
      </section>

      <section className="process-band" aria-labelledby="process-title">
        <div className="process-intro"><span className="section-kicker">DARI BRIEF SAMPAI SELESAI</span><h2 id="process-title">Empat langkah.<br />Satu alur yang transparan.</h2></div>
        <ol className="process-steps">
          <li><span>01</span><strong>Sepakati brief</strong><small>Kriteria dan tenggat</small></li>
          <li><span>02</span><strong>Kunci dana</strong><small>Per milestone</small></li>
          <li><span>03</span><strong>Kirim hasil</strong><small>Preview tercatat</small></li>
          <li><span>04</span><strong>Setujui atau auto-release</strong><small>Sengketa tetap tersedia</small></li>
        </ol>
      </section>

      <section className="workspace-experience" aria-label="Area kerja escrow">
      <section className="workspace-intro" aria-labelledby="workspace-title">
        <div><span className="section-kicker">RUANG KERJA</span><h2 id="workspace-title">Mulai atau lanjutkan proyek.</h2><p>Hubungkan wallet untuk membuat escrow atau memuat proyek yang sudah berjalan.</p></div>
        <a href="#create-project" className="workspace-cta">Buat escrow <span aria-hidden="true">↗</span></a>
      </section>

      <div className="overview-grid">
        <article className="overview-card"><span className="overview-icon violet">◈</span><div><small>STATUS KONEKSI</small><strong>{account ? "Wallet terhubung" : "Belum terhubung"}</strong><em>{chainId === 11155111 ? "Sepolia Testnet" : "Hubungkan ke Sepolia"}</em></div></article>
        <article className="overview-card"><span className="overview-icon green">▤</span><div><small>PROYEK AKTIF</small><strong>{projectData ? `Proyek #${projectData.id}` : "Belum dipilih"}</strong><em>{projectData ? `${projectData.milestoneCount} milestone` : "Muat proyek untuk melihat detail"}</em></div></article>
        <article className="overview-card"><span className="overview-icon blue">◷</span><div><small>TAHAP PEKERJAAN</small><strong>{milestonesData.length ? `${milestonesData.filter((item) => [0, 1, 2, 5].includes(item.status)).length} berjalan` : "Siap dimulai"}</strong><em>{milestonesData.length ? `${milestonesData.length} milestone tercatat` : "Buat atau muat proyek"}</em></div></article>
      </div>

      {/* Alerts */}
      {statusMsg && (
        <div className="feedback-banner success p-3 rounded-lg text-sm break-all" role="status" aria-live="polite">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="feedback-banner error p-3 rounded-lg text-sm break-all" role="alert">
          {errorMsg}
        </div>
      )}

      {/* Contract Addresses Config */}
      <details className="contract-settings">
        <summary><span>⚙</span> Pengaturan jaringan & kontrak <small>Alamat kontrak aktif</small></summary>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Alamat MilestoneEscrow</label>
            <input
              value={escrowAddress}
              onChange={(e) => setEscrowAddress(e.target.value)}
              className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Alamat MockArbitrator (ERC-792)</label>
            <input
              value={arbitratorAddress}
              onChange={(e) => setArbitratorAddress(e.target.value)}
              className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-xs font-mono"
            />
          </div>
        </div>
      </details>

      {/* Create Project Section */}
      <section id="create-project" className="section-card p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
        <div className="section-heading"><div><span className="step-label">LANGKAH 01 <b>·</b> CLIENT</span><h2>Buat proyek baru</h2><p>Atur mitra kerja, ruang lingkup, dan pembayaran per tahap.</p></div><span className="heading-symbol">＋</span></div>
        <form onSubmit={handleCreateProject} className="space-y-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Alamat Wallet Freelancer</label>
            <input
              required
              placeholder="0x..."
              value={freelancerInput}
              onChange={(e) => setFreelancerInput(e.target.value)}
              className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-sm font-mono"
            />
          </div>

          <div className="space-y-3">
            {newMilestones.map((m, idx) => (
              <div key={idx} className="milestone-editor space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-semibold text-indigo-400">Milestone #{idx}</span>
                  {newMilestones.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setNewMilestones(newMilestones.filter((_, i) => i !== idx))}
                      className="text-xs text-rose-400 hover:underline cursor-pointer"
                    >
                      Hapus
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Nominal (ETH)</label>
                    <input
                      required
                      value={m.amountEth}
                      onChange={(e) => {
                        const copy = [...newMilestones];
                        copy[idx].amountEth = e.target.value;
                        setNewMilestones(copy);
                      }}
                      className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Deadline Kerja (Menit)</label>
                    <input
                      required
                      type="number"
                      value={m.deadlineMinutes}
                      onChange={(e) => {
                        const copy = [...newMilestones];
                        copy[idx].deadlineMinutes = e.target.value;
                        setNewMilestones(copy);
                      }}
                      className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Review Timeout (Detik)</label>
                    <input
                      required
                      type="number"
                      value={m.reviewTimeoutSeconds}
                      onChange={(e) => {
                        const copy = [...newMilestones];
                        copy[idx].reviewTimeoutSeconds = e.target.value;
                        setNewMilestones(copy);
                      }}
                      className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 items-end">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">CID Kriteria IPFS</label>
                    <input
                      required
                      placeholder="bafkrei... (unggah file atau tempel CID)"
                      value={m.criteriaCid}
                      onChange={(e) => {
                        const copy = [...newMilestones];
                        copy[idx].criteriaCid = e.target.value;
                        setNewMilestones(copy);
                      }}
                      className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Upload Kriteria ke IPFS Lokal</label>
                    <input
                      type="file"
                      onChange={(e) => handleUploadCriteria(idx, e.target.files?.[0])}
                      className="block w-full text-xs text-slate-400 file:mr-2 file:py-1 file:px-3 file:rounded file:border-0 file:bg-slate-800 file:text-slate-200 hover:file:bg-slate-700"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() =>
                setNewMilestones([
                  ...newMilestones,
                  { amountEth: "0.01", criteriaCid: "", deadlineMinutes: "60", reviewTimeoutSeconds: "120" },
                ])
              }
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium cursor-pointer"
            >
              + Tambah Milestone
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-semibold cursor-pointer"
            >
              Buat &amp; Kunci Proyek
            </button>
          </div>
          <p className="form-hint"><span>i</span> Setelah proyek dibuat, muat ID proyek pada bagian Kelola Proyek. Client kemudian mendanai tiap milestone melalui tombol <strong>Fund Milestone</strong>.</p>
        </form>
      </section>

      {/* Project Inspector & Actions */}
      <section id="project-manager" className="section-card p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="section-heading"><div><span className="step-label">LANGKAH 02 <b>·</b> CLIENT / FREELANCER</span><h2>Kelola proyek</h2><p>Masukkan ID proyek untuk melihat progres dan tindakan berikutnya.</p></div></div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="0"
              value={projectIdInput}
              onChange={(e) => setProjectIdInput(e.target.value)}
              className="w-24 px-3 py-1.5 rounded bg-slate-950 border border-slate-700 text-sm"
              placeholder="ID"
            />
            <button
              onClick={loadProject}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold cursor-pointer"
            >
              Muat Proyek
            </button>
          </div>
        </div>

        {projectData && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono space-y-1">
              <div>
                <span className="text-slate-400">Client:</span> {projectData.client}{" "}
                {isClient && <span className="text-indigo-400 font-sans font-semibold">(Anda)</span>}
              </div>
              <div>
                <span className="text-slate-400">Freelancer:</span> {projectData.freelancer}{" "}
                {isFreelancer && <span className="text-emerald-400 font-sans font-semibold">(Anda)</span>}
              </div>
              <div>
                <span className="text-slate-400">Arbitrator (ERC-792):</span> {projectData.arbitrator} |{" "}
                <span className="text-slate-400">Biaya Arbitrase:</span>{" "}
                {ethers.formatEther(arbitrationCostWei)} ETH
              </div>
            </div>

            <div className="space-y-3">
              {milestonesData.map((m) => (
                <div key={m.id} className="milestone-card p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <div className="font-semibold text-white">
                      Milestone #{m.id} — {ethers.formatEther(m.amount)} ETH
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-950 text-indigo-300 border border-indigo-800">
                      {STATUS_LABELS[m.status]}
                    </span>
                  </div>

                  <div className="text-xs text-slate-400 space-y-1 font-mono">
                    <div>
                      Kriteria IPFS:{" "}
                      <a
                        href={getIPFSGatewayUrl(m.criteriaCid)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-400 underline"
                      >
                        {m.criteriaCid}
                      </a>
                    </div>
                    {m.previewCid && (
                      <div>
                        Preview IPFS:{" "}
                        <a
                          href={getIPFSGatewayUrl(m.previewCid)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-400 underline"
                        >
                          {m.previewCid}
                        </a>
                      </div>
                    )}
                    {m.clientEvidenceCid && (
                      <div>
                        Bukti Client: <a href={getIPFSGatewayUrl(m.clientEvidenceCid)} target="_blank" rel="noreferrer" className="text-amber-300 underline">{m.clientEvidenceCid}</a>
                      </div>
                    )}
                    {m.freelancerEvidenceCid && (
                      <div>
                        Bukti Freelancer: <a href={getIPFSGatewayUrl(m.freelancerEvidenceCid)} target="_blank" rel="noreferrer" className="text-amber-300 underline">{m.freelancerEvidenceCid}</a>
                      </div>
                    )}
                    <div>
                      Deadline: {new Date(m.deadline * 1000).toLocaleString("id-ID")} | Review Timeout:{" "}
                      {m.reviewTimeout} detik
                    </div>
                    {m.submittedAt > 0 && (
                      <div>
                        Diserahkan: {new Date(m.submittedAt * 1000).toLocaleString("id-ID")} | Batas
                        Auto-Release:{" "}
                        {new Date((m.submittedAt + m.reviewTimeout) * 1000).toLocaleString("id-ID")}
                      </div>
                    )}
                  </div>

                  {/* Role-specific Actions */}
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800/80">
                    {/* Status 0: Created -> Client Fund */}
                    {m.status === 0 && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          runTx(`Mendanai Milestone #${m.id}`, async () =>
                            (await getSignerEscrow()).fundMilestone(projectData.id, m.id, {
                              value: m.amount,
                            })
                          )
                        }
                        className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold cursor-pointer"
                      >
                        Fund Milestone (Client)
                      </button>
                    )}

                    {/* Status 1: Funded -> Freelancer Submit OR Client Reclaim Expired */}
                    {m.status === 1 && (
                      <div className="w-full space-y-2">
                        <div className="flex flex-wrap gap-2 items-center">
                          <input
                            type="file"
                            onChange={(e) => handleUploadPreview(m.id, e.target.files?.[0])}
                            className="text-xs text-slate-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:bg-slate-800 file:text-slate-200"
                          />
                          <input
                            placeholder="CID Preview IPFS"
                            value={previewCids[m.id] || ""}
                            onChange={(e) =>
                              setPreviewCids((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs font-mono flex-1 min-w-48"
                          />
                          <button
                            disabled={busy || !previewCids[m.id]}
                            onClick={() =>
                              runTx(`Submit Hasil Milestone #${m.id}`, async () =>
                                (await getSignerEscrow()).submitWork(
                                  projectData.id,
                                  m.id,
                                  previewCids[m.id]
                                )
                              )
                            }
                            className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold cursor-pointer"
                          >
                            Submit Hasil (Freelancer)
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              runTx(`Reclaim Expired Milestone #${m.id}`, async () =>
                                (await getSignerEscrow()).reclaimExpiredMilestone(
                                  projectData.id,
                                  m.id
                                )
                              )
                            }
                            className="px-3 py-1.5 rounded bg-amber-700 hover:bg-amber-600 text-xs font-semibold cursor-pointer"
                          >
                            Tarik Dana Expired (Client)
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Status 2: Submitted -> Client Approve / Dispute OR Freelancer AutoRelease */}
                    {m.status === 2 && (
                      <>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runTx(`Approve Milestone #${m.id}`, async () =>
                              (await getSignerEscrow()).approveMilestone(projectData.id, m.id)
                            )
                          }
                          className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold cursor-pointer"
                        >
                          Approve &amp; Cairkan (Client)
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runTx(`Auto-Release Milestone #${m.id}`, async () =>
                              (await getSignerEscrow()).claimAfterTimeout(projectData.id, m.id)
                            )
                          }
                          className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
                        >
                          Klaim Auto-Release (Freelancer)
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runTx(`Ajukan Sengketa Milestone #${m.id}`, async () =>
                              (await getSignerEscrow()).raiseDispute(projectData.id, m.id, {
                                value: arbitrationCostWei,
                              })
                            )
                          }
                          className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-xs font-semibold cursor-pointer"
                        >
                          Ajukan Dispute (Client - {ethers.formatEther(arbitrationCostWei)} ETH)
                        </button>
                      </>
                    )}

                    {/* Status 5: Disputed -> Freelancer Defense OR Client Default OR Arbitrator Ruling */}
                    {m.status === 5 && (isClient || isFreelancer) && (
                      <div className="w-full space-y-2 rounded border border-amber-900 p-3">
                        <p className="text-xs text-amber-200">Bukti sengketa: unggah berkas non-sensitif ke IPFS. CID pertama tiap pihak dikunci dan tidak dapat diganti.</p>
                        {((isClient && !m.clientEvidenceCid) || (isFreelancer && !m.freelancerEvidenceCid)) && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input type="file" onChange={(e) => handleUploadEvidence(m.id, e.target.files?.[0])} className="text-xs text-slate-400" />
                            <input
                              placeholder="CID bukti sengketa"
                              value={evidenceCids[m.id] || ""}
                              onChange={(e) => setEvidenceCids((prev) => ({ ...prev, [m.id]: e.target.value }))}
                              className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs font-mono flex-1 min-w-48"
                            />
                            <button
                              disabled={busy || !evidenceCids[m.id]}
                              onClick={() => runTx("Kirim Bukti Sengketa", async () =>
                                (await getSignerEscrow()).submitDisputeEvidence(projectData.id, m.id, evidenceCids[m.id].trim())
                              )}
                              className="px-3 py-1.5 rounded bg-amber-700 hover:bg-amber-600 disabled:opacity-50 text-xs font-semibold"
                            >Kunci CID Bukti</button>
                          </div>
                        )}
                      </div>
                    )}
                    {m.status === 5 && !m.disputeCreated && (
                      <>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runTx(`Setor Deposit Pembelaan #${m.id}`, async () =>
                              (await getSignerEscrow()).fundDisputeDefense(projectData.id, m.id, {
                                value: arbitrationCostWei,
                              })
                            )
                          }
                          className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-xs font-semibold cursor-pointer"
                        >
                          Setor Deposit Pembelaan (Freelancer -{" "}
                          {ethers.formatEther(arbitrationCostWei)} ETH)
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runTx(`Klaim Default Sengketa #${m.id}`, async () =>
                              (await getSignerEscrow()).claimDisputeDefault(projectData.id, m.id)
                            )
                          }
                          className="px-3 py-1.5 rounded bg-rose-700 hover:bg-rose-600 text-xs font-semibold cursor-pointer"
                        >
                          Klaim Default Win (Client)
                        </button>
                      </>
                    )}

                    {m.status === 5 && m.disputeCreated && (
                      <div className="flex flex-wrap items-center gap-2 w-full">
                        <span className="text-xs text-amber-300 font-mono">
                          ERC-792 Dispute ID: #{m.disputeId}
                        </span>
                        <select
                          value={rulingChoices[m.id] || "2"}
                          onChange={(e) =>
                            setRulingChoices((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                          className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs"
                        >
                          <option value="1">{RULING_LABELS[1]}</option>
                          <option value="2">{RULING_LABELS[2]}</option>
                          <option value="3">{RULING_LABELS[3]}</option>
                        </select>
                        <button
                          disabled={busy}
                          onClick={() =>
                            runTx(`Eksekusi Putusan Arbitrase #${m.disputeId}`, async () =>
                              (await getSignerArbitrator()).giveRuling(
                                m.disputeId,
                                Number(rulingChoices[m.id] || "2")
                              )
                            )
                          }
                          className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-xs font-semibold cursor-pointer"
                        >
                          Putus Sengketa (Arbitrator)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      </section>
      <footer className="site-footer">
        <a className="brand-lockup" href="#top" aria-label="Kembali ke atas"><span className="brand-mark">M</span><span><strong>milestone</strong></span></a>
        <p>Escrow milestone untuk kerja digital yang lebih terstruktur.</p>
        <a href="#top">Kembali ke atas ↑</a>
      </footer>
      </main>
    </div>
  );
}
