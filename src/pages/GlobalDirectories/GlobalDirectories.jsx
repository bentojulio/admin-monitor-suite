import { useMemo, useState } from "react";
import { Breadcrumb, Tabs } from "@a12e/accessmonitor-ds";
import "./style.users.css";
import { Link } from "react-router-dom";
import { 
    dataHeaders as dataHeadersBar, 
    columnsOptions as columnsOptionsBar, 
    dataList as dataListBar, 
    headersBarLine as headerBarlineBar,
    barData as barDataBar,
    barOptions as barOptionsBar
  } from "../../components/BarLineGraph/table.config.jsx";
import { useTheme } from "../../context/ThemeContext.jsx";
import TabGlobalAMS from "./components/TabGlobalAMS.jsx";
import { TabGlobalObservatory } from "./components/TabGlobalObservatory.jsx";
import { barOptionsDark } from "../Websites/table.config.jsx";
import { useTranslation } from 'react-i18next';
import { createSharedRadarDeps } from "../../hooks/useRadarAverages";
const GlobalDirectories = () => {
  const { theme } = useTheme();
  const { t } = useTranslation();
  // O Tabs do DS monta as duas abas ao mesmo tempo: os radares AMS e Observatório partilham a
  // listagem de diretórios e cada /analytics/directory/{id}, em vez de os pedirem duas vezes.
  const radarDeps = useMemo(() => createSharedRadarDeps(), []);
  const [statsTitle] = useState([

    { subtitle: 'Sítios Web', subtitle2: "" },
    { subtitle: 'Sítios Web não conformes', subtitle2: "" },
    { subtitle: 'Sítios Web conformes', subtitle2: "" },
    {
      subtitle: "Conformidade A",
      subtitle2: "Sem erros de nível A"
    },
    {
      subtitle: "Conformidade AA",
      subtitle2: "Sem Erros de Nível A + AA"
    }, {
      subtitle: "Conformidade AAA",
      subtitle2: "Sem erros de nível A + AA + AAA"
    }

  ])
  const breadcrumbs = [
    { children: <Link to="/dashboard/home">Início</Link> },
    { title: "Global" }
  ];
const barDataCopy = JSON.parse(JSON.stringify(barDataBar));
const barOptionsCopy = JSON.parse(JSON.stringify(barOptionsBar));
const tabs = [
  {
    eventKey: "ams",
    title: "AMS",
    component: <TabGlobalAMS 
        theme={theme}
        radarDeps={radarDeps}
        columnsOptionsBar={columnsOptionsBar}
        barDataCopy={barDataCopy}
        barOptionsCopy={theme === "light" ? barOptionsCopy : barOptionsDark}
        dataHeadersBar={dataHeadersBar}
        dataListBar={dataListBar}
        headerBarlineBar={headerBarlineBar}
        statsTitle={statsTitle}
    />
  },
  {
    eventKey: "observatory",
    title: "Observatório",
    component: <TabGlobalObservatory  
        theme={theme}
        radarDeps={radarDeps}
        columnsOptionsBar={columnsOptionsBar}
        barDataCopy={barDataCopy}
        barOptionsCopy={theme === "light" ? barOptionsCopy : barOptionsDark}
        dataHeadersBar={dataHeadersBar}
        dataListBar={dataListBar}
        headerBarlineBar={headerBarlineBar}
        statsTitle={statsTitle}
    />
  }
  
]
  return (

    <div>
      <Breadcrumb data={breadcrumbs} tagHere={t('BREADCRUMB.tag_here')} />
      <h1>Dados Globais</h1>
      <Tabs tabs={tabs} defaultActiveKey="ams" />
    </div>
  )
}

export default GlobalDirectories;