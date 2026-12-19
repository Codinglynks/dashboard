// Repris de src/App.jsx d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish) : traduction des réponses
// d'École Directe (devoirs, messages, vie scolaire, emploi du temps) en objets utilisés par les composants.
// Le corps des fonctions est inchangé ; seules les dépendances (magasin de données `getUserData` /
// `changeUserData`, classe `File` de téléchargement) sont injectées par Panel (src/edp/EdpProvider.tsx).

export function apiBoolean(value) {
    return value === true || value === 1 || value === "1" || value === "true";
}

export function normalizeTimetableSubject(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]/gi, "")
        .toUpperCase();
}

export function homeworkMatchesCourse(homework, course) {
    const homeworkCode = normalizeTimetableSubject(homework?.codeMatiere || homework?.subjectCode);
    const courseCode = normalizeTimetableSubject(course?.codeMatiere);
    if (homeworkCode && courseCode && homeworkCode === courseCode) {
        return true;
    }

    const homeworkSubject = normalizeTimetableSubject(homework?.matiere || homework?.subject);
    const courseSubject = normalizeTimetableSubject(course?.matiere || course?.text);
    if (!homeworkSubject || !courseSubject) {
        return false;
    }

    return homeworkSubject === courseSubject
        || (Math.min(homeworkSubject.length, courseSubject.length) >= 5
            && (homeworkSubject.startsWith(courseSubject) || courseSubject.startsWith(homeworkSubject)));
}

export function enrichTimetableWithHomework(courses, homeworkByDate) {
    return (courses ?? []).map((course) => {
        const courseDate = String(course.start_date ?? "").slice(0, 10);
        const matchingHomework = (homeworkByDate?.[courseDate] ?? [])
            .filter((homework) => homeworkMatchesCourse(homework, course))
            .filter((homework) => homework.type === "task" || apiBoolean(homework.aFaire)
                || (homework.aFaire && typeof homework.aFaire === "object")
                || apiBoolean(homework.isInterrogation ?? homework.interrogation))
            .map((homework) => ({
                effectue: homework.isDone ?? homework.effectue ?? homework.aFaire?.effectue,
                interrogation: homework.isInterrogation ?? homework.interrogation,
            }));
        const courseHomework = matchingHomework.length ? matchingHomework : (course.homeworkSummary ?? []);

        return {
            ...course,
            devoirAFaire: apiBoolean(course.devoirAFaire) || courseHomework.length > 0,
            homeworkSummary: courseHomework,
            homeworkDone: courseHomework.length > 0
                ? courseHomework.every((homework) => apiBoolean(homework.effectue))
                : apiBoolean(course.homeworkDone),
            homeworkInterrogation: courseHomework.length > 0
                ? courseHomework.some((homework) => apiBoolean(homework.interrogation))
                : apiBoolean(course.homeworkInterrogation),
        };
    });
}

export function hasDetailedHomeworkDay(homeworks) {
    return Array.isArray(homeworks) && (homeworks.length === 0 || homeworks.every((homework) =>
        Object.prototype.hasOwnProperty.call(homework, "teacher")
        || Object.prototype.hasOwnProperty.call(homework, "content")
        || Object.prototype.hasOwnProperty.call(homework, "sessionContent")));
}

export function storedCourseworkForCourse(homeworks, course) {
    return homeworks.filter((item) => homeworkMatchesCourse(item, course)).map((item) => ({
        id: item.id,
        subject: item.subject || course.subject,
        teacher: item.teacher || course.teacher,
        hasHomework: item.type === "task",
        isInterrogation: apiBoolean(item.isInterrogation),
        isDone: item.type === "task" ? apiBoolean(item.isDone) : null,
        assignedOn: item.addDate || null,
        homeworkContent: item.content || "",
        sessionContent: item.sessionContent || "",
        files: item.files ?? [],
        sessionFiles: item.sessionContentFiles ?? [],
    }));
}

export function createSorters({ getUserData, changeUserData, File }) {
    const useUserData = (data = "") => (data ? { set: (value) => changeUserData(data, value), get: () => getUserData(data) } : { set: changeUserData, get: getUserData });

    function sortNextHomeworks(homeworks) { // This function will sort (I would rather call it translate) the EcoleDirecte response to a better js object
        const upcomingAssignments = []
        const sortedHomeworks = Object.fromEntries(Object.entries(homeworks).map((day) => {
            return [day[0], day[1].map((homework, i) => {
                const { codeMatiere, aFaire, donneLe, effectue, idDevoir, interrogation, matiere, /* rendreEnLigne, documentsAFaire // I don't know what to do with that for now */ } = homework;
                const task = {
                    id: idDevoir,
                    type: aFaire ? "task" : "sessionContent",
                    subjectCode: codeMatiere,
                    subject: matiere,
                    addDate: donneLe,
                    isInterrogation: interrogation,
                    isDone: effectue,
                }

                if (interrogation && upcomingAssignments.length < 3) {
                    upcomingAssignments.push({
                        date: day[0],
                        id: idDevoir,
                        index: i,
                        subject: matiere,
                        subjectCode: codeMatiere,
                    });
                }

                return task;
            })]
        }))

        if (upcomingAssignments.length > 0) {
            let i = 0;
            while (upcomingAssignments.length < 3) {
                upcomingAssignments.push({
                    id: "dummy" + i,
                });
                i++;
            }
        }
        changeUserData("upcomingAssignments", upcomingAssignments)
        return sortedHomeworks
    }

    function sortDayHomeworks(homeworks) { // This function will sort (I would rather call it translate) the EcoleDirecte response to a better js object 
        const sortedHomeworks = Object.fromEntries(Object.entries(homeworks).map((day) => {
            return [day[0], day[1].map((homework) => {
                const { aFaire, codeMatiere, id, interrogation, matiere, nomProf } = homework;
                var contenuDeSeance = homework.contenuDeSeance;
                if (!aFaire && !contenuDeSeance) {
                    return null;
                }

                if (!contenuDeSeance) {
                    contenuDeSeance = aFaire.contenuDeSeance;
                }

                if (aFaire) {

                    const { donneLe, effectue, contenu, documents } = aFaire;

                    return {
                        id: id,
                        type: "task",
                        subjectCode: codeMatiere,
                        subject: matiere,
                        addDate: donneLe,
                        isInterrogation: interrogation,
                        isDone: effectue,
                        teacher: nomProf,
                        content: contenu,
                        files: (documents ?? []).map((e) => (new File(e.id, e.type, e.libelle, undefined, { idDevoir: aFaire.idDevoir || id }))),
                        sessionContent: contenuDeSeance?.contenu,
                        sessionContentFiles: (contenuDeSeance?.documents ?? []).map((e) => (new File(e.id, e.type, e.libelle, undefined, { idDevoir: aFaire.idDevoir || id })))
                    }
                }
                else {
                    // This handles the case where there is no homework but there is a session content. I think it can be improved but for now it's fine
                    return {
                        id: id,
                        type: "sessionContent",
                        subjectCode: codeMatiere,
                        subject: matiere,
                        addDate: day[0],
                        teacher: nomProf,
                        sessionContent: contenuDeSeance?.contenu,
                        // Panel : `idDevoir` comme pour un devoir (téléchargement depuis l'emploi du temps).
                        sessionContentFiles: (contenuDeSeance?.documents ?? []).map((e) => (new File(e.id, e.type, e.libelle, undefined, { idDevoir: id })))
                    }
                }
            }).filter((item) => item)]
        }))
        return sortedHomeworks
    }


    function sortMessageFolders(messages, origin = 0) {
        const oldMessageFolders = useUserData("messageFolders").get();
        let sortedMessageFolders = messages.classeurs.filter((folder) => (oldMessageFolders === undefined || !oldMessageFolders.some((oldFolder) => oldFolder.id === folder.id))).map((folder) => {
            return {
                id: folder.id,
                name: folder.libelle,
                fetchInitiated: false,
                fetched: origin === folder.id
            }
        });
        if (oldMessageFolders === undefined) {
            sortedMessageFolders.unshift({
                id: 0,
                name: "Boîte de réception",
                fetchInitiated: true,
                fetched: origin === 0
            })
        } else {
            sortedMessageFolders.unshift(oldMessageFolders.map((folder) => { folder.id === origin && (folder.fetched = true); return folder }));
            sortedMessageFolders = sortedMessageFolders.flat();
        }
        // Add hardcoded folders
        if (!sortedMessageFolders.some((folder) => folder.id === -1)) {
            sortedMessageFolders.push({
                id: -1,
                name: "Envoyés",
                fetchInitiated: false,
                fetched: origin === -1
            })
        }
        if (!sortedMessageFolders.some((folder) => folder.id === -2)) {
            sortedMessageFolders.push({
                id: -2,
                name: "Archivés",
                fetchInitiated: false,
                fetched: origin === -2
            })
        }
        if (!sortedMessageFolders.some((folder) => folder.id === -3)) {
            sortedMessageFolders.push({
                id: -3,
                name: "Nouveau dossier",
                // This is a virtual folder (it doesn't exist at all, it's just a button to create a new folder so it doesn't need to be fetched)
                fetchInitiated: true,
                fetched: true
            })
        }
        if (!sortedMessageFolders.some((folder) => folder.id === -4)) {
            sortedMessageFolders.push({
                id: -4,
                name: "Brouillons",
                fetchInitiated: false,
                fetched: origin === -4
            })
        }

        return sortedMessageFolders;
    }


    function sortMessages(messages, type) {
        let sortedMessages = [];
        // This handles the special folders (sent, received, archived) by adressign them an unused folderId
        if (type === "received") {
            sortedMessages = messages.messages.received.map((message) => {
                return {
                    date: message.date,
                    files: structuredClone(message.files)?.map((file) => new File(file.id, file.type, file.libelle)),
                    from: message.from,
                    id: message.id,
                    folderId: message.idClasseur,
                    read: message.read,
                    subject: message.subject,
                    content: null,
                    // ...
                }
            });
        } else if (type === "sent") {
            sortedMessages = messages.messages.sent.map((message) => {
                return {
                    date: message.date,
                    files: structuredClone(message.files)?.map((file) => new File(file.id, file.type, file.libelle)),
                    from: message.from,
                    id: message.id,
                    folderId: -1,
                    read: message.read,
                    subject: message.subject,
                    content: null,
                    // ...
                }
            });
        }
        else if (type === "archived") {
            sortedMessages = messages.messages.archived.map((message) => {
                return {
                    date: message.date,
                    files: structuredClone(message.files)?.map((file) => new File(file.id, file.type, file.libelle)),
                    from: message.from,
                    id: message.id,
                    folderId: -2,
                    read: message.read,
                    subject: message.subject,
                    content: null,
                    // ...
                }
            });
        }
        else if (type === "draft") {
            sortedMessages = messages.messages.draft.map((message) => {
                return {
                    date: message.date,
                    files: structuredClone(message.files)?.map((file) => new File(file.id, file.type, file.libelle)),
                    from: message.from,
                    id: message.id,
                    folderId: -4,
                    read: message.read,
                    subject: message.subject,
                    content: null,
                    // ...
                }
            });
        }

        return sortedMessages;
    }

    function sortMessageContent(messageContent) {
        if (!messageContent) {
            return;
        }
        const oldSortedMessages = useUserData("sortedMessages").get();
        const targetMessageIdx = oldSortedMessages.findIndex((item) => item.id === messageContent.id);
        oldSortedMessages[targetMessageIdx].read = true;
        oldSortedMessages[targetMessageIdx].files = messageContent.files.map((file) => new File(file.id, file.type, file.libelle));
        oldSortedMessages[targetMessageIdx].content = {
            id: messageContent.id,
            subject: messageContent.subject,
            date: messageContent.subject,
            content: messageContent.content
            // ...
        };
        useUserData("sortedMessages").set(oldSortedMessages);
    }

    function sortSchoolLife(schoolLife, activeAccount) {
        const sortedSchoolLife = {
            delays: [],
            absences: [],
            sanctions: [],
            incidents: []
        };
        schoolLife[activeAccount]?.absencesRetards.concat(schoolLife[activeAccount].sanctionsEncouragements ?? []).forEach((item) => {
            const newItem = {};
            newItem.type = item.typeElement;
            newItem.id = item.id;
            newItem.isJustified = item.justifie;
            newItem.date = new Date(item.date);
            newItem.displayDate = item.displayDate;
            newItem.duration = item.libelle;
            newItem.reason = item.motif;
            newItem.comment = item.commentaire;
            newItem.todo = item.aFaire;
            newItem.by = item.par;
            switch (newItem.type) {
                case "Retard":
                    sortedSchoolLife.delays.push(newItem);
                    break;

                case "Absence":
                    sortedSchoolLife.absences.push(newItem);
                    break;

                case "Punition":
                    sortedSchoolLife.sanctions.push(newItem);
                    break;
                case "Incident":
                    sortedSchoolLife.incidents.push(newItem);
                    break;

                default:
                    break;
            }
        });

        changeUserData("sortedSchoolLife", sortedSchoolLife);
    }

    //////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    //                                                                                                                                                                                  //
    //                                                                                  Fetch Functions                                                                                 //
    //                                                                                                                                                                                  //
    //////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

    return { sortNextHomeworks, sortDayHomeworks, sortMessageFolders, sortMessages, sortMessageContent, sortSchoolLife };
}
