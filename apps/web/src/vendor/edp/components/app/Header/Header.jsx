
import { useState, useRef, useEffect, useContext, Suspense } from "react";
import { Link, useLocation, useNavigate, useParams, useMatch, useMatches, Outlet } from "react-router-dom";

import HeaderNavigationButton from "./HeaderNavigationButton";
import AccountSelector from "./AccountSelector";

import PanelLogo from "../../graphics/PanelLogo";
import DashboardIcon from "../../graphics/DashboardIcon";
import HomeworksIconOfficial from "../../graphics/HomeworksIconOfficial";
import GradesIcon from "../../graphics/GradesIcon";
import TimetableIcon from "../../graphics/TimetableIcon";
import MessagingIcon from "../../graphics/MessagingIcon";
import BottomSheet from "../../generic/PopUps/BottomSheet";


import { AppContext } from "../../../App";

import { currentPeriodEvent } from "../../generic/events/setPeriodEvent";
import Snowfall from "../../generic/events/christmas/Snowfall";
import "../../generic/events/christmas/garland.css";

import "./Header.css";


// Panel : entrées de navigation supplémentaires (Tâches, Agenda, Gmail, Admin) passées par `extraNavigationButtons`,
// modules École Directe masqués quand il n'est pas rattaché (`edEnabled`), retour/patch notes/mentions d'EDP retirés.
export default function Header({ accountsList, setActiveAccount, activeAccount, isLoggedIn, fetchUserTimeline, timeline, isFullScreen, isTabletLayout, logout, edEnabled = true, extraNavigationButtons = [], accountMenuLinks = [] }) {
    const navigate = useNavigate();
    const location = useLocation();

    const { globalSettings, useUserData, isStandaloneApp, useUserSettings } = useContext(AppContext);

    const { userId } = useParams();

    const settings = useUserSettings();

    const isPartyModeEnabled = settings.get("isPartyModeEnabled");

    const isPeriodEventEnabled = settings.get("isPeriodEventEnabled");


    const headerLogoRef = useRef(null);
    // const isFirstFrame = useRef(true);


    const handleUserId = (userId) => {
        if (userId >= 0 && userId < accountsList.length) {
            setActiveAccount(parseInt(userId));
        } else {
            setActiveAccount(0);
        }
    }

    useEffect(() => {
        if (userId !== undefined) {
            handleUserId(parseInt(userId));
        }
    }, [userId]);

    // handle notifications
    function calculateNotificationsNumber(timeline) {
        const notifications = useUserData().get("notifications") ?? {};
        // reset notifications
        notifications.grades = 0;
        notifications.messaging = 0;
        notifications.account = 0;

        for (const eventKey in timeline[activeAccount]) {
            const event = timeline[activeAccount][eventKey];
            // if ((new Date(accountsList[activeAccount].lastConnection)).getTime() > (new Date(event.date)).getTime()) {
            //     continue;
            // }
            switch (event.typeElement) {
                case "Note":
                    // if ((new Date(accountsList[activeAccount].lastConnection)).getTime() < (new Date(event.date)).getTime()) {
                    if ((Date.now() - (new Date(event.date)).getTime()) < (3 * 1000 * 60 * 60 * 24)) {
                        let newGradesNb = 1;
                        if (event.titre === "Nouvelles évaluations") {
                            newGradesNb = event.contenu.split("/").length;
                        }
                        notifications.grades = (notifications.grades ?? 0) + newGradesNb;
                    }
                    break;

                case "Messagerie":
                    notifications.messaging = (notifications.messaging ?? 0) + 1;
                    break;

                case "VieScolaire":
                case "Document":
                    notifications.account = (notifications.account ?? 0) + 1;
                    break;
            }
        }
        useUserData().set("notifications", notifications)
    }

    useEffect(() => {
        const controller = new AbortController();
        if (isLoggedIn && edEnabled) {
            if (timeline.length < 1 || timeline[activeAccount] === undefined) {
                fetchUserTimeline(controller);
            } else {
                calculateNotificationsNumber(timeline);
            }
        }

        return () => {
            // console.log("controller.abort")
            controller.abort();
        }
    }, [timeline, isLoggedIn, activeAccount]);


    // if (isFirstFrame.current) {
    //     handleUserId(parseInt(userId));
    //     isFirstFrame.current = false;
    // }


    const notifications = useUserData().get("notifications");
    const headerNavigationButtons = [
        {
            enabled: true,
            id: 1,
            name: "dashboard",
            title: "Accueil",
            link: `/app/${activeAccount}/dashboard`,
            icon: <DashboardIcon />,
            notifications: notifications?.dashboard || 0,
            isNew: false
        },
        {
            enabled: edEnabled,
            id: 2,
            name: "grades",
            title: "Notes",
            link: `/app/${activeAccount}/grades`,
            icon: <GradesIcon />,
            notifications: notifications?.grades || 0,
            isNew: false
        },
        {
            enabled: edEnabled,
            id: 3,
            name: "homeworks",
            title: "Cahier de texte",
            link: `/app/${activeAccount}/homeworks`,
            icon: <HomeworksIconOfficial />,
            notifications: notifications?.homeworks || 0,
            isNew: false
        },
        {
            enabled: edEnabled,
            id: 4,
            name: "timetable",
            title: "Emploi du temps",
            link: `/app/${activeAccount}/timetable`,
            icon: <TimetableIcon />,
            notifications: notifications?.timetable || 0,
            isNew: false
        },
        {
            enabled: edEnabled,
            id: 5,
            name: "messaging",
            title: "Messagerie",
            link: `/app/${activeAccount}/messaging`,
            icon: <MessagingIcon />,
            notifications: notifications?.messaging || 0,
            isNew: false
        }
    ].concat(extraNavigationButtons);
    // Behavior


    // JSX
    return (
        <div id="app">
            {isPartyModeEnabled && isPeriodEventEnabled && currentPeriodEvent === "christmas" && (
                <ul className="lightrope">
                    {Array(150).fill(0).map((_, index) => <li key={index} />)}
                </ul>
            )}
            {!isFullScreen && <div className={`header-container${isStandaloneApp ? " standalone" : ""}`}>
                <header className={`header-menu${headerNavigationButtons.filter((button) => button.enabled).length > 5 ? " crowded" : ""}`}>
                    <div className="header-logo-container">
                        <Link to="dashboard" tabIndex="-1" ref={headerLogoRef} >
                            <PanelLogo id="header-logo" />
                        </Link>
                    </div>

                    <nav className="navbar">
                        <ul className="header-button-list">
                            {headerNavigationButtons.map((headerButton) => (headerButton.enabled &&
                                <li className={`header-button-container`} key={headerButton.id} id={headerButton.name}>
                                    <HeaderNavigationButton className={(location.pathname === headerButton.link || (headerButton.match && headerButton.match(location.pathname))) ? " selected" : ""} link={headerButton.link} icon={headerButton.icon} title={headerButton.title} notifications={headerButton.notifications} isNew={headerButton.isNew} />
                                </li>
                            )
                            )}
                        </ul>
                    </nav>
                    {isTabletLayout === false &&
                        <div className="account-selection">
                            <AccountSelector accountsList={accountsList} activeAccount={activeAccount} setActiveAccount={setActiveAccount} isTabletLayout={isTabletLayout} logout={logout} extraLinks={accountMenuLinks} />
                        </div>
                    }
                </header>
            </div>}

            <main className="content">
                <Suspense>
                    {isTabletLayout === true &&
                        <div className="account-selection">
                            <AccountSelector accountsList={accountsList} activeAccount={activeAccount} setActiveAccount={setActiveAccount} isTabletLayout={isTabletLayout} logout={logout} extraLinks={accountMenuLinks} />
                        </div>
                    }
                    <Outlet />
                </Suspense>
            </main>
            {
                isPartyModeEnabled
                && isPeriodEventEnabled
                && currentPeriodEvent === "christmas"
                && <Snowfall />
            }
        </div>
    )
}
