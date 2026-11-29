// Panel : suppression de crypto-js, uuid et js-sha256 (servaient au stockage local des identifiants
// École Directe et aux webhooks d'EDP, retirés).

export function areOccurenciesEqual(obj1, obj2) {
    if (typeof obj1 !== "object" || typeof obj2 !== "object") {
        return obj1 === obj2;
    }
    if (obj1?.length !== obj2?.length) {
        return false;
    }
    for (const i in obj1) {
        if (obj2.hasOwnProperty(i)) {
            if (!areOccurenciesEqual(obj1[i], obj2[i])) {
                return false;
            }
        }
    }
    return true;
}

export function createUserLists(accountNumber) {
    const list = [];
    for (let i = 0; i < accountNumber; i++) {
        list.push(undefined);
    }
    return list;
}

export function getISODate(date) {
    if (typeof date === "string") {
        date = new Date(date)
    }
    return date.getUTCFullYear() +
        "-" +
        (date.getUTCMonth() + 1 + "").padStart(2, "0") +
        "-" +
        date.getUTCDate().toString().padStart(2, "0")
}

export function capitalizeFirstLetter(string) {
    return string.charAt(0).toUpperCase() + string.slice(1);
}

export function decodeBase64(string) {
    const decodedText = atob(string);

    const bytes = new Uint8Array(decodedText.length);
    for (let i = 0; i < decodedText.length; i++) {
        bytes[i] = decodedText.charCodeAt(i);
    }

    const textDecoder = new TextDecoder('utf-8');
    const output = textDecoder.decode(bytes);

    return output;
}

export function getBrowser() { // I didn't check all browsers, see : https://developer.mozilla.org/en-US/docs/Web/HTTP/Browser_detection_using_the_user_agent#browser_name_and_version
    const UA = navigator.userAgent
    return (
        (UA.includes("OPR/") || UA.includes("Opera/")) ? "Opera" : // verified on my computer
            (UA.includes("Chromium/")) ? "Chromium" : // not verified
                (UA.includes("SeaMonkey/")) ? "Seamonkey" : // I honestly hope people don't use this anymore
                    (UA.includes("Firefox/")) ? "Firefox" : // verified on my computer
                        (UA.includes("Edg/")) ? "Edge" : // verified on my computer
                            (UA.includes("DuckDuckGo/") || UA.includes("Ddg/")) ? "DuckDuckGo" : // OK
                               (UA.includes("Chrome/")) ? "Chrome" : // verified on my computer
                                   "Safari" // not verified
    )
}

export function getOS() {
    const userAgent = window.navigator.userAgent,
        platform = window.navigator?.userAgentData?.platform || window.navigator.platform,
        macosPlatforms = ['macOS', 'Macintosh', 'MacIntel', 'MacPPC', 'Mac68K'],
        windowsPlatforms = ['Win32', 'Win64', 'Windows', 'WinCE'],
        iosPlatforms = ['iPhone', 'iPad', 'iPod'];
    let os = null;

    if (macosPlatforms.indexOf(platform) !== -1) {
        os = 'MacOS';
    } else if (iosPlatforms.indexOf(platform) !== -1) {
        os = 'iOS';
    } else if (windowsPlatforms.indexOf(platform) !== -1) {
        os = 'Windows';
    } else if (/Android/.test(userAgent)) {
        os = 'Android';
    } else if (/Linux/.test(platform)) {
        os = 'Linux';
    }

    return os;
}

// Panel : exportée pour les identifiants numériques stables des tâches du panel (src/edp/tasks-adapter.ts).
export function fnv1a(str) {
    let hash = 0x811c9dc5;
    for (const char of String(str ?? "")) {
        hash ^= char.codePointAt(0);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash;
}

export function textToHSL(str, initialS = 42, initialL = 73, variationS = 10, variationL = 10) {
    // Panel : hachage FNV-1a 32 bits (au lieu de js-sha256, retiré) : même principe, couleur stable par texte.
    const l = fnv1a(str + "#l") % 10000;
    const h = fnv1a(str + "#h") % 10000;
    const s = fnv1a(str + "#s") % 10000;
    return [360 * (h / 9999), initialS + variationS * (s / 9999), initialL + variationL * (l / 9999)]; // [{0-360}, {70-100}, {40-70}]
}

export function removeAccents(str) {
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function anonymizeTeacher(teacher) {
    return teacher.split(" ").map((str) => "-".repeat(str.length)).join(" ")
}