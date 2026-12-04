import "./wellness/wellness.css";
import { lazy, Suspense, type ReactElement } from "react";
import { PrivacyAccountPage } from "./wellness/operational/PrivacyAccountPage";
import {
	WaitlistConfirmPage,
	WaitlistDeletePage,
	WaitlistUnsubscribePage,
} from "./wellness/operational/WaitlistActionPage";
import { WellnessClerkProvider } from "./wellness/operational/WellnessClerkProvider";
import { WellnessHomePage } from "./wellness/WellnessHomePage";
import type { WellnessLocale } from "./wellness/types";
import type { WellnessRoute } from "./wellness/WellnessInfoPage";

const StudioPage = lazy(() => import("./studio/StudioPage"));

const WellnessInfoPage = lazy(() =>
	import("./wellness/WellnessInfoPage").then((module) => ({
		default: module.WellnessInfoPage,
	})),
);

export default function App() {
	return (
		<WellnessClerkProvider>
			<AppRoutes />
		</WellnessClerkProvider>
	);
}

function AppRoutes() {
	const path = window.location.pathname.replace(/\/+$/, "").toLowerCase() || "/";
	if ((path === "/" || path === "/studio") && import.meta.env.VITE_WUJUD_STUDIO_ENABLED === "1") {
		return <Suspense fallback={<div className="route-loading">WUJUD</div>}><StudioPage /></Suspense>;
	}
	const directRoutes: Record<string, WellnessRoute> = {
		"/how-it-works": "how-it-works",
		"/eight-week-journey": "eight-week-journey",
		"/pricing": "pricing",
		"/safety": "safety",
		"/about": "about",
		"/privacy": "privacy",
		"/terms": "terms",
		"/data-deletion": "data-deletion",
		"/contact": "contact",
	};

	if (path === "/account" || path === "/account/privacy") {
		if (path === "/account") {
			window.history.replaceState(null, "", "/account/privacy");
		}
		return <PrivacyAccountPage />;
	}

	const waitlistRoutes: Record<string, (locale: WellnessLocale) => ReactElement> = {
		"/waitlist/confirm": (locale) => <WaitlistConfirmPage locale={locale} />,
		"/waitlist/unsubscribe": (locale) => <WaitlistUnsubscribePage locale={locale} />,
		"/waitlist/delete": (locale) => <WaitlistDeletePage locale={locale} />,
	};
	const waitlistRoute = waitlistRoutes[path];
	if (waitlistRoute) {
		return waitlistRoute(readPageLocale());
	}

	const directRoute = directRoutes[path];
	if (directRoute) {
		return (
			<Suspense fallback={<div className="route-loading">WUJUD</div>}>
				<WellnessInfoPage route={directRoute} />
			</Suspense>
		);
	}

	return <WellnessHomePage />;
}

function readPageLocale(): WellnessLocale {
	try {
		const stored = window.localStorage.getItem("wujud-wellness-locale");
		if (stored === "en" || stored === "ar") return stored;
	} catch {
		/* ignore */
	}
	return document.documentElement.lang === "en" ? "en" : "ar";
}
