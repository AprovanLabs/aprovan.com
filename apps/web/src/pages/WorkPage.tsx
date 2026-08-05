/**
 * /work — the product showcase that used to sit on the home page.
 *
 * Moved here for the registry launch: on the home page it signalled "agency",
 * which is the signal the launch copy is trying to remove. It is still real
 * credibility, just for a different audience.
 */
import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import { useEffect } from "react";
import { SiteLayout } from "../components/SiteLayout";
import logoBw from "../resources/logo/logo-bw.svg";
import lahiloLogo from "../resources/logo/logo-lahilo.svg";

interface Product {
  title: string;
  href?: string;
  description: string;
  platforms: React.ReactNode;
  logo: React.ReactNode;
  image: { src: string; alt: string };
}

const PRODUCTS: Product[] = [
  {
    title: "Lahilo",
    href: "https://lahilo.aprovan.com",
    description: "Language learning done naturally",
    platforms: (
      <>
        <MonitorIcon className="size-4" />
        <SmartphoneIcon className="size-4" />
      </>
    ),
    logo: <img alt="Lahilo" className="h-6" src={lahiloLogo} />,
    image: { src: "/images/lahilo-reader.png", alt: "Lahilo reader" },
  },
  {
    title: "ERM",
    href: "https://extron-remote-management.web.app/",
    description: "Ag-tech monitoring app — on the App Store and Google Play",
    platforms: <SmartphoneIcon className="size-4" />,
    logo: <img alt="" className="h-6" src={logoBw} />,
    image: { src: "/images/erm-assets.png", alt: "ERM asset monitoring" },
  },
  {
    title: "Lotus Technical",
    description: "Staffing website and job portal",
    platforms: <MonitorIcon className="size-4" />,
    logo: <img alt="" className="h-6" src={logoBw} />,
    image: { src: "/images/lotus-home.png", alt: "Lotus Technical home" },
  },
  {
    title: "El Yankee",
    href: "https://elyankee.org",
    description: "Study abroad blogging site",
    platforms: <MonitorIcon className="size-4" />,
    logo: <img alt="" className="h-6" src={logoBw} />,
    image: { src: "/images/elyankee-home.png", alt: "El Yankee home" },
  },
];

export default function WorkPage() {
  // index.html carries the home page's title/OG tags; override for this route
  // so a shared /work link doesn't read as the registry launch page.
  useEffect(() => {
    document.title = "Work — Aprovan";
  }, []);

  return (
    <SiteLayout current="work">
      <section className="mx-auto w-full max-w-6xl px-4 pb-20 pt-16 sm:pt-20">
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-5xl">
          Also built by Aprovan
        </h1>
        <p className="mt-4 max-w-xl text-muted-foreground">
          Client and in-house products shipped before and alongside the
          platform.
        </p>

        <div className="mt-12 grid gap-6 sm:grid-cols-2">
          {PRODUCTS.map((product) => {
            const body = (
              <>
                <div className="aspect-[16/10] overflow-hidden border-b bg-muted">
                  <img
                    alt={product.image.alt}
                    className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                    loading="lazy"
                    src={product.image.src}
                  />
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold">{product.title}</h2>
                    <span className="ml-auto flex items-center gap-1.5 text-muted-foreground">
                      {product.platforms}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {product.description}
                  </p>
                </div>
              </>
            );
            const cardClass =
              "group flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md";
            return product.href ? (
              <a
                className={cardClass}
                href={product.href}
                key={product.title}
                rel="noreferrer"
                target="_blank"
              >
                {body}
              </a>
            ) : (
              <div className={cardClass} key={product.title}>
                {body}
              </div>
            );
          })}
        </div>
      </section>
    </SiteLayout>
  );
}
