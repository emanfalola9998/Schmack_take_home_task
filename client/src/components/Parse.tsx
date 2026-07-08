import React, { useState } from 'react'

interface ParseResponse  {
    intro_copy?: string
    primary_cta?: string;
    feature_1_headline?: string;
    feature_1_copy?: string;
    feature_2_headline?: string
    feature_2_copy?: string
    footer?: string
}

interface TranslateResponse {
    html: string;
    translated: Record<string, string>;
    warnings: { field: string; type: string }[];
}


const Parse = () => {
    const [translateResult, setTranslateResult] = useState<TranslateResponse | null>(null);
    const [text, setText] = useState<string>("")
    const [toggle, setToggle] = useState<boolean>(false)
    const [language, setLanguage] = useState<string>("")
    const [file, setFile] = useState<File | null>(null);
    const [error, setError] = useState<string | null>(null)
    const [parsedData, setParsedData] = useState<ParseResponse | null>(null)



    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        const url = "http://localhost:3001/api/parse"

        e.preventDefault()

        const formData = new FormData();
        if (!language) {
            setError("Language not selected")
            return
        }

        formData.append("language", language)

        if (toggle){
            if (text === "") return 
            formData.append("text", text)
        }
        else {
            if(file == null) return
            formData.append("file", file)
        }

        try {
            const response = await fetch(url, { method: "POST", body: formData });

            if (!response.ok) {
                setError(`Request failed with status ${response.status}`);
                return;
            }

            const data = await response.json();
            setParsedData(data)

        } catch (err) {
            setError("Could not reach the server");
        }
    }

    const handleTranslate = async () => {
        const url = "http://localhost:3001/api/translate"

        if (!parsedData) return

        try {
            const response = await fetch(url, {
                method: "POST", 
                body: JSON.stringify({content: parsedData, language: language}),
                headers: {
                "Content-Type": "application/json"
                }
            })
            if (!response.ok) {
                setError(`Request failed with status ${response.status}`);
                return;
            }

            const data = await response.json();
            setTranslateResult(data)
        } catch (err) {
            setError("Could not reach server")
        } 
    }
    

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const selected = e.target.files?.[0];
        setFile(selected ?? null);
    };

    const languageCodes = [
        {code: "AR", label: "Arabic"},
        {code: "BG", label: "Bulgarian"},
        {code: "CS", label: "Czech"},
        {code: "DA", label: "Danish"},
        {code: "DE", label: "German"},
        {code: "EN", label:  "English"},
        {code: "ES", label: "Spanish"},
        {code: "FR", label: "French"},
        {code: "IT", label: "Italian"},
        {code: "JA", label: "Japanese"},
        {code: "PL", label: "Polish"},
        {code: "ZH", label: "Chinese"}
    ]

    

    return (
        <div>
            <h1>Email Translator</h1>
            <form className='flex flex-row justify-center  items-center p-4 gap-8 text-amber-600' onSubmit={(e) => handleSubmit(e)}>
                <select className='' value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="" disabled hidden>Select a language...</option>
                {languageCodes.map(eachLanguage => (
                    <option key={eachLanguage.code} value={eachLanguage.code}>{eachLanguage.label}</option>
                ))}
                </select>


                {toggle ? 
                    (
                        <textarea 
                            placeholder='Please enter your text here...'
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                        />
                    
                    )
                    : 
                    (
                        <input 
                            className=''
                            type="file"
                            accept=".txt,.docx,.json,.csv"
                            onChange={handleFileChange}
                        />
                    )
                    
                }
                {error && <p>{error}</p>}
                <button type="button" className='gap-2 cursor-pointer  p-4 bg-black rounded-2xl' onClick={() => setToggle(!toggle)}>Switch Input type</button>
                <button type="submit" className='gap-2 cursor-pointer  p-4 bg-black rounded-2xl'>Submit</button>
            </form>{
                
            }
            <div>
                <div className='flex flex-col gap-8'>
                {!translateResult && parsedData?.intro_copy}
                {!translateResult && parsedData?.primary_cta}
                {!translateResult && parsedData?.feature_1_headline}
                {!translateResult && parsedData?.feature_1_copy}
                {!translateResult && parsedData?.feature_2_headline}
                {!translateResult && parsedData?.feature_2_copy}
                {!translateResult && parsedData?.footer}
                {!translateResult && parsedData && <div><button className="gap-2 cursor-pointer  p-4 bg-black rounded-2xl"  onClick={handleTranslate}>Translate</button></div>
                }
                </div>
                
            </div>

            <div className='flex items-center justify-center mt-20 '>
                {translateResult && 
                <iframe srcDoc={translateResult.html} className="w-[650px] h-[800px] items-center "> 
                    
                </iframe>
            }     
            </div>
      
        </div>
    )
}

export default Parse
