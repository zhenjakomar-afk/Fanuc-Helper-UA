/* No field value, generated program, or machine data is collected. */
(() => {
    "use strict";
    const content = document.getElementById("content");
    const endpoint = document.querySelector('meta[name="fanuc-help-endpoint"]').content;
    const sections = {
        "Программа G71 / G70": "Создание программы",
        "Калькуляторы": "Калькуляторы"
    };
    const fields = {
        allowanceX:"Припуск по X (U)", allowanceZ:"Припуск по Z (W)", depth:"Глубина G71 (U)",
        retract:"Отвод G71 (R)", correction:"Коррекция радиуса", feed:"Подача F", contour:"Контур для G70",
        approachX:"Подвод X", approachZ:"Подвод Z", endX:"Конечный X", endZ:"Конечный Z",
        startX:"Стартовый X", startZ:"Стартовый Z", safeZ:"Безопасный Z", insertWidth:"Ширина пластины",
        grooveWidth:"Ширина канавки", grooveSide:"Тип канавки", depthP:"Глубина врезания P",
        depthZ:"Глубина по Z", stepQ:"Шаг Q", q:"Параметр Q", p:"Параметр P", drillZ:"Глубина сверления Z",
        threadX:"Конечный диаметр резьбы X", threadZ:"Конечный Z резьбы", threadP:"Высота профиля P",
        threadF:"Шаг резьбы F", threadType:"Тип резьбы", threadDirection:"Направление резьбы",
        threadAngle:"Угол профиля", threadSystem:"Система резьбы", inchSize:"Дюймовый размер",
        chamfer:"Выход резьбы", firstQ:"Минимальная глубина прохода Q", secondQ:"Глубина первого прохода Q",
        finishR:"Чистовой припуск R", finishPasses:"Число чистовых проходов", rpm:"Обороты S",
        maxRpm:"Максимальные обороты S", cuttingSpeed:"Скорость резания S", tool:"Номер инструмента",
        programNumber:"Номер программы", calcDiameter:"Диаметр детали", calcSpeed:"Скорость резания",
        calcRPM:"Обороты шпинделя", taperAngle:"Угол конуса", taperD:"Большой диаметр",
        taperSmallD:"Малый диаметр", taperL:"Длина конуса", radiusAngle:"Угол дуги",
        radiusDirection:"Направление дуги", radiusR:"Радиус дуги", radiusStartX:"Начальный X дуги",
        radiusStartZ:"Начальный Z дуги", radiusEndX:"Конечный X дуги", radiusEndZ:"Конечный Z дуги",
        radiusTargetX:"Расчёт конечного X", radiusTargetZ:"Расчёт конечного Z",
        radiusX:"Координата X дуги", radiusZ:"Координата Z дуги"
    };
    const simFields = {mode:"Режим просмотра",step:"Блок или операция",diam:"Диаметр заготовки",
        length:"Длина заготовки",paths:"Траектория",zoom:"Масштаб",front:"Вид на торец"};
    let last = null, pending;
    function activeContext(el) {
        const page = sections[content.querySelector("h2")?.textContent.trim()] || "Fanuc Helper UA";
        if (!el?.isConnected || !content.contains(el)) return {section:page};
        if (el.closest("#fanucSim") || el.id === "openFanucSim") {
            const key = el.dataset.sim;
            return {section:"3D-симулятор", ...(Object.hasOwn(simFields,key)?{field:simFields[key]}:{})};
        }
        if (el.closest("#result")) return {section:"Готовая программа"};
        const title = el.closest(".cycle")?.querySelector("h3")?.textContent || "";
        const operation = title.match(/\bG(?:01|70|71|74|75|76|83)\b/)?.[0];
        if (el.closest(".point-row")) {
            const map = {X:"Конечный диаметр X",Z:"Конечная координата Z",R:"Радиус дуги R"};
            const field = el.tagName === "SELECT" ? "Выбор G00/G01/G02/G03" : map[el.placeholder];
            return {section:page,operation:"G71",...(field?{field}:{})};
        }
        const key = el.id.split("_")[0];
        const field = Object.hasOwn(fields,key)?fields[key]:undefined;
        return {section:page,...(operation?{operation}:{}),...(field?{field}:{})};
    }
    for (const event of ["focusin","pointerdown"]) {
        content.addEventListener(event,e=>{last=e.target.closest("input,select,textarea,button") || e.target;});
    }
    document.querySelector(".menu").addEventListener("click",()=>{last=null;});
    const open = document.createElement("button");
    open.type = "button"; open.id = "fanuc-help-open"; open.textContent = "Помощь";
    document.querySelector(".container").append(open);
    const dialog = document.createElement("dialog");
    dialog.id = "fanuc-help"; dialog.setAttribute("aria-labelledby","fanuc-help-title");
    dialog.innerHTML = `
        <form>
            <h2 id="fanuc-help-title">Помощник Fanuc Helper UA</h2>
            <p data-help-context></p>
            <label for="fanuc-help-question">Твой вопрос</label>
            <textarea id="fanuc-help-question" maxlength="800" rows="3" required></textarea>
            <p class="help-note">В Cloudflare Workers AI отправятся только текст вопроса и названия раздела, операции и поля. Не вставляй рабочий G-код или закрытые данные.</p>
            <div class="help-controls"><button type="submit">Спросить ИИ</button><button type="button">Закрыть</button></div>
            <p data-help-status aria-live="polite"></p>
            <div data-help-answer></div>
        </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector("form"), status = dialog.querySelector("[data-help-status]");
    const answer = dialog.querySelector("[data-help-answer]"), textarea = dialog.querySelector("textarea");
    const submit = dialog.querySelector('button[type="submit"]');
    let context;
    open.addEventListener("click",()=>{
        context = activeContext(last);
        dialog.querySelector("[data-help-context]").textContent = Object.values(context).join(" · ");
        status.textContent = endpoint ? "" : "Это черновик. ИИ пока не подключён.";
        answer.textContent = "";
        textarea.value = "";
        submit.disabled = !endpoint;
        dialog.showModal();
    });
    dialog.querySelector('button[type="button"]').addEventListener("click",()=>dialog.close());
    dialog.addEventListener("close",()=>{pending?.abort();pending=undefined;});
    form.addEventListener("submit",async e=>{
        e.preventDefault();
        const question = textarea.value.trim();
        if(!endpoint || !question || pending) return;
        status.textContent="Готовлю ответ…";answer.textContent="";submit.disabled=true;
        const controller = new AbortController();
        pending=controller;
        const timer=setTimeout(()=>controller.abort(),18000);
        try {
            const r=await fetch(endpoint,{
                method:"POST",credentials:"omit",referrerPolicy:"no-referrer",
                headers:{"Content-Type":"application/json"},
                body:JSON.stringify({context,question}),signal:controller.signal
            });
            if(!r.ok)throw new Error(String(r.status));
            const result=await r.json();
            if(typeof result.answer!=="string" || !result.answer.trim()) throw new Error("empty");
            if(pending!==controller) return;
            answer.textContent=result.answer;
            status.textContent="Подсказка для работы с приложением, не проверка станочной программы.";
        } catch(e) {
            if(pending!==controller) return;
            status.textContent = e.message==="429" ? "Лимит запросов исчерпан. Попробуй позже." : "Не удалось получить ответ. Попробуй ещё раз.";
        } finally {
            clearTimeout(timer);
            if(pending===controller){submit.disabled=false;pending=undefined;}
        }
    });
})();
