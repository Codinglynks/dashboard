// Extrait de src/utils/utils.js d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish).
// Seules les fonctions utilisées par les composants repris sont conservées (pas de chiffrement ni de webhook).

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

export function textToHSL(str, initialS = 42, initialL = 73, variationS = 10, variationL = 10) {
    const int = parseInt(sha256(str), 16);
    const l = int % 10000;
    const h = Math.round((int % (10 ** 8)) / (10 ** 4));
    const s = Math.round((int % (10 ** 12)) / (10 ** 8));
    return [360 * (h / 9999), initialS + variationS * (s / 9999), initialL + variationL * (l / 9999)]; // [{0-360}, {70-100}, {40-70}]
}

export function removeAccents(str) {
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function anonymizeTeacher(teacher) {
    return teacher.split(" ").map((str) => "-".repeat(str.length)).join(" ")
}
