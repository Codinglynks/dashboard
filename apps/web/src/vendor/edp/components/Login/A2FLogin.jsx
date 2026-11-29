
import { useState } from "react";
import ContentLoader from "react-content-loader";

import "./A2FLogin.css";
import PopUp from "../generic/PopUps/PopUp";
import RadioButton from "../generic/UserInputs/RadioButton";
import Button from "../generic/UserInputs/Button";
import ScrollShadedDiv from "../generic/CustomDivs/ScrollShadedDiv";

// Panel : la question et les propositions (déjà décodées) viennent de notre backend, qui interroge École
// Directe ; la réponse choisie est renvoyée par son index (`onAnswer`), jamais en direct à École Directe.
export default function A2FLogin({ question, propositions = [], onAnswer, ...props }) {
    const A2FForm = question ? { question, propositions } : {};
    const [isOpen, setIsOpen] = useState(true);
    const [choice, setChoice] = useState(null);
    const [errorMessage, setErrorMessage] = useState(null);
    const [busy, setBusy] = useState(false);

    const handleA2FSubmit = async (event) => {
        event.preventDefault();
        if (choice === null || busy) {
            return;
        }
        setBusy(true);
        const error = await onAnswer(Number(choice));
        setBusy(false);
        if (error) {
            setErrorMessage(error);
        }
    }

    // JSX
    return (
        <PopUp className="A2F-login" externalClosing={!isOpen} {...props}>
            <h2>Authentification à deux facteurs</h2>
            <p className="explanation">Ce formulaire est une mesure de sécurité mise en place par EcoleDirecte afin de vérifier votre identité.</p>
            <form id="A2F-login-form" onSubmit={handleA2FSubmit}>
                {A2FForm.question ? <h3>{A2FForm.question}</h3> : <h3><ContentLoader
                    // animate={settings.get("displayMode") === "quality"}
                    speed={1}
                    // backgroundColor={actualDisplayTheme === "dark" ? "#63638c" : "#9d9dbd"}
                    // foregroundColor={actualDisplayTheme === "dark" ? "#7e7eb2" : "#bcbce3"}
                    backgroundColor="#63638c"
                    foregroundColor="#7e7eb2"
                    height="25"
                    width="300"
                >
                    <rect x="0" y="0" rx="10" ry="10" style={{ width: "100%", height: "100%" }} />
                </ContentLoader></h3>}
                <ScrollShadedDiv className="A2F-answers-container">
                    {Object.keys(A2FForm).length > 0
                        ? <div className="A2F-answers">
                            {A2FForm.propositions.map((answer, index) => <RadioButton id={`A2F-login-${index}`} name="A2F-fieldset" key={`${index}-${answer}`} data-value={index} onChange={(event) => setChoice(event.target.dataset.value)}>{answer}</RadioButton>)}
                        </div>
                        : <div className="A2F-answers">
                            {Array.from({ length: 11 }, (_, index) => <div className="A2F-content-loader-container" key={crypto.randomUUID()}>
                                <ContentLoader
                                    // animate={settings.get("displayMode") === "quality"}
                                    speed={1}
                                    // backgroundColor={actualDisplayTheme === "dark" ? "#63638c" : "#9d9dbd"}
                                    // foregroundColor={actualDisplayTheme === "dark" ? "#7e7eb2" : "#bcbce3"}
                                    backgroundColor="#63638c"
                                    foregroundColor="#7e7eb2"
                                    height="20"
                                    width="20"
                                >
                                    <rect x="0" y="0" rx="10" ry="10" style={{ width: "100%", height: "100%" }} />
                                </ContentLoader>
                                <ContentLoader
                                    // animate={settings.get("displayMode") === "quality"}
                                    speed={1}
                                    // backgroundColor={'#4b48d9'}
                                    // foregroundColor={'#6354ff'}
                                    backgroundColor="#63638c"
                                    foregroundColor="#7e7eb2"
                                    height="25"
                                    width="100"
                                >
                                    <rect x="0" y="0" rx="10" ry="10" style={{ width: "100%", height: "100%" }} />
                                </ContentLoader>
                            </div>)}
                        </div>
                    }
                </ScrollShadedDiv>
                {errorMessage && <p className="A2F-error-message">{errorMessage}</p>}
                <div className="A2F-buttons">
                    <Button className="cancel-A2F" onClick={() => setIsOpen(false)}>Annuler</Button>
                    <Button className="submit-A2F" type="submit" state={busy ? "submitting" : undefined}>{busy ? "Vérification..." : "Valider"}</Button>
                </div>
            </form>
        </PopUp>
    );
}