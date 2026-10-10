

**THE DEVELOPMENT OF RUNA: AGENTIC ROBOTIC PROCESS AUTOMATION FOR MALWARE DETECTION AND SECURITY WITH INTELLIGENT PROCESS AUTOMATION FOR PHILIPPINE CHRISTIAN UNIVERSITY \- DASMARIÑAS COMPUTER LABORATORIES**

**A Thesis Project Proposal Presented to the**

**Faculty of the College of Informatics** 

**Philippine Christian University \- Dasmariñas, Cavite**

**In Partial Fulfillment**

**of the Requirements for the Degree of**

**Bachelor of Science in Computer Science**

**Casio, Gen Benedict C.**

**Grospe, Neil Christian R.**

**Iledan, John Benedict P.**

**Pardiñas, Markjay R.**

## **2025 \- 2026**

**EXECUTIVE SUMMARY**

This thesis project, entitled The Development of RUNA: Agentic Robotic Process Automation System for Malware Detection and Security with Intelligent Process Automation for Philippine Christian University – Dasmariñas Computer Laboratories, presents a Windows-based desktop prototype designed to address fragmented and manual laboratory management processes at PCU – Dasmariñas. Currently, attendance monitoring, website access control, malware protection, and student productivity support operate without a unified governance framework. RUNA integrates attendance-related session monitoring, configurable website access control, multi-layered local malware scanning using ClamAV, administrative event visibility, and a guided productivity assistant into a single bounded agentic platform. The academic assistance component is grounded in retrieval-augmented generation (RAG) using curated institutional and scholarly sources, while the security side includes a prototype-level supervised machine learning pipeline for threat detection and behavioral anomaly detection, evaluated using Precision, Recall, and F1 Score. The system executes low-risk multi-step tasks within predefined permissions while escalating high-risk or irreversible actions for human review, ensuring supervised autonomy and institutional accountability. The study aims to design, develop, and evaluate a governance-aware agentic automation prototype that demonstrates a feasible and responsible model for academic laboratory management at Philippine Christian University – Dasmariñas.  
**Keywords**: Robotic Process Automation, Agentic AI, Malware Detection, Web Governance, Bounded Autonomy, PCU Dasmariñas	

**APPROVAL SHEET**

This thesis project proposal titled: **The Development of RUNA: Agentic Robotic Process Automation for Malware Detection and Security with Intelligent Process Automation for Philippine Christian University \- Dasmariñas Computer Laboratories** prepared and submitted by **Gen Benedict C. Casio**, **Neil Christian R. Grospe**, **John Benedict P. Iledan**, and **Markjay R. Pardiñas**, in partial fulfillment of the requirements for the degree of Bachelor of Science in Computer Science, has been examined and is recommended for acceptance and approval.

**Eleandro C. Anciro, LPT**  
Computer Science Project Adviser

       Accepted and approved by the Thesis Project Review Panel   
    in Partial fulfillment of the requirements of the degree of  
    Bachelor of Science in Computer Science

                 **Jared E. Alabanza                                   Kem Warren P. Ambojia, LPT, MSIT**  
                    Panel Member                                                              Panel Member

**Rolando A. Austria, PhD**  
Lead panelist

            **Noted by:**

             **Jason A. Sespeñe, MIT                                                  Rolando A. Austria, PhD**  
               Thesis Coordinator                                                   	Dean, College of Informatics

**TABLE OF CONTENTS**  
   **Page**  
**TITLE PAGE**  ……………….………………..…………………...………….... I  
**EXECUTIVE SUMMARY** ………….….…………………………………….. II  
**APPROVAL SHEET** ……………….….………….…….…………………….. III  
**TABLE OF CONTENTS** ………………….………………………………….. IV  
**LIST OF FIGURES** ……………………………………….……………....….. VI  
**LIST OF TABLES** .……….…………….…………………………………..… VII  
**LIST OF APPENDICES** …….…….…………….…….………………..…… VIII  
**LIST OF APPENDIX FIGURES** …………….………….…………………… IX

**CHAPTER I \- INTRODUCTION**  
	Project Context …………………………………….…………………….. 1  
	Statement of the Problem ……………………………..…………………. 3  
	Objectives of the Study ……………………………….…………………. 4  
	Scope and Limitations of the Study ………………..……………………. 6  
	Significance of the Study ………………………….…………………….. 9  
	Definition of Terms ………….…………….……….…………….……... 11

**CHAPTER II \- REVIEW OF RELATED LITERATURE**  
Review of Related Literature …………………………………………… 15  
Synthesis of Literature …….….…………...…………………………….. 22  
Research Framework ……………….…………………………………… 24  
		Theoretical Framework ………….……………………………… 24  
		Conceptual Framework ……….………………………………… 28  
		Software Algorithms Used ……………………………………… 30  
	Resources ……………………………………...………………………… 33  
		Software Requirements ……………………………………….… 33  
Hardware Requirements ………………….……………………... 34

**CHAPTER III \- RESEARCH METHODOLOGY**  
	Research Method Used ………………………………………………….. 35  
Population Frame and Sampling Scheme ………...……………………... 36  
Description of the Respondents ……………….…………………..…….. 37  
Machine Learning Development Procedure …………………….…….… 37  
Research Instruments Used ………………….……………………..…… 37  
Data Gathering Procedure …………………….………………...………. 38  
Statistical Treatment of Data ………………….……………………….... 39  
Calendar of Activities ………………………………….………………... 40

**REFERENCES** ………………………………………..……………..………… 41  
**APPENDICES** …………………………………………………………………. 46

		   
 **LIST OF FIGURES**

 **Figure									   Page**

 **2.1**	Theoretical Framework Diagram …………………..………..……….. 27  
 **2.2**	Conceptual Framework Diagram ………………………..…..……..… 28  
 **3.1**	Iterative SDLC Methodology ………………………..….……………. 36

**LIST OF TABLES**

**Table                                                                                                              Page**

**1**	Adjective Rating Scale for SUS Score Interpretation ………..…….. 39  
**2**	Gantt Chart of Activities ……………………...……………..……... 40

**LIST OF APPENDICES**

**Appendix									Page**

**A**	Accomplishment and Consultation Forms .…….….……………….. 47  
**B**	Thesis Recommendation Letter ……….…………..…………...…… 55  
**C**	English Critic’s Evaluation Form ………………….………..……… 56

**LIST OF APPENDIX FIGURES**

**Appendix								         	  Page**  
**Figure**

**A**	Accomplishment and Consultation Form Week 1 .………….……….. 47  
**B**	Accomplishment and Consultation Form Week 2 ………….……...… 48  
**C**	Accomplishment and Consultation Form Week 3 …………………… 49  
**D**	Accomplishment and Consultation Form Week 4 …………………… 50  
**E**	Accomplishment and Consultation Form Week 5 …………………… 51  
**F**	Accomplishment and Consultation Form Week 6 …………………… 52  
**G**	Accomplishment and Consultation Form Week 7 …………………… 53  
**H**	Accomplishment and Consultation Form Week 8 …………………… 54  
> > > > > >   
           **CHAPTER I**  
   					    **INTRODUCTION OF THE STUDY**

**PROJECT CONTEXT**  
	Educational computer laboratories have evolved into managed digital environments where operational efficiency, cybersecurity, policy enforcement, and user support must function together. Recent advances in AI-driven automation have further enabled systems to support goal-directed, multi-step actions across tools and services, with agentic AI increasingly associated with systems that can interpret goals, adapt to changing inputs, and operate with bounded autonomy rather than requiring manual control at every step (Sudarshan et al., 2025).  
Despite these developments, the application of agentic AI to academic computer laboratories remains underexplored. Higher education institutions stand at the edge of a new paradigm as AI evolves beyond passive tools into autonomous agents, yet adoption is still nascent and accompanied by significant institutional challenges (Al-Hinai et al., 2026). Currently, the PCU-Dasmariñas computer laboratories rely on management conditions characterized by manual attendance tracking, inconsistent website filtering, reactive antivirus practices, and the absence of integrated productivity automation. Studies on agentic AI in academic institutional settings indicate that such systems could support automation of scheduling, administrative workflows, and research assistance — but also require careful attention to accountability, privacy, user agency, and equity (Ayinde et al., 2026). Existing solutions inspired by conventional laboratory or cyber café monitoring systems address only basic supervision without offering coordinated security intelligence, governance-aware monitoring, or context-sensitive AI assistance suited to an educational environment. 

To address this gap, this study proposes RUNA, a desktop-based bounded agentic Robotic Process Automation prototype for selected PCU-Dasmariñas computer laboratories. The system integrates attendance-related monitoring, configurable website access control, malware detection for files and removable media, administrative visibility over security events, and a guided productivity assistant within a single platform. Its AI component will be trained and adapted for academic use and further augmented with retrieval-augmented generation (RAG) so that responses are grounded in approved institutional documents, laboratory policies, and curated academic references before output is generated. This design allows the system to interpret user and administrator goals, coordinate approved tools, execute low-risk multi-step actions, retain task context, and escalate high-risk or irreversible actions for human review.

**STATEMENT OF THE PROBLEM**  
PCU-Dasmariñas computer laboratories currently rely on fragmented and partly manual processes for attendance-related monitoring, website access control, malware protection, and student productivity support. This fragmented arrangement increases administrative burden, weakens security enforcement, and limits the university’s ability to manage laboratory operations through a coherent digital governance framework. While conventional automation can address repetitive rule-based tasks, it is often insufficient for situations that require contextual interpretation, multi-step coordination, and selective escalation. Conversely, fully autonomous or ungrounded AI may introduce unacceptable risks in educational settings if deployed without clear controls over scope, permissions, and human accountability.  
The challenge, therefore, is not merely to automate isolated laboratory functions, but to design a system that can coordinate them intelligently while preserving institutional oversight. In particular, the study also examines how an academically grounded AI assistant, supported by RAG, can provide relevant and reliable support based on approved university materials rather than generic model outputs. The proposed study addresses this challenge by exploring a bounded agentic desktop platform that combines automation, security, governance-oriented assistance, and retrieval-grounded academic support in a manner appropriate for a university laboratory environment.

**General Problem**  
How can a bounded agentic desktop-based Robotic Process Automation system be designed and developed for all PCU-Dasmariñas computer laboratories to integrate attendance monitoring, malware detection, web governance, and guided productivity assistance while maintaining safety, accountability, and human oversight over high-risk actions?

**Specific Problems**

1. What functional and non-functional requirements should be identified for a bounded agentic desktop platform intended to support attendance-related monitoring, website governance, malware detection, and guided productivity assistance in all PCU-Dasmariñas computer laboratories?  
2. What system architecture and core feature set are appropriate for implementing bounded agentic behavior, including goal interpretation, tool coordination, task-state awareness, and risk-based escalation, in the proposed platform?  
3. How can the proposed system distinguish between low-risk tasks that may be executed autonomously within approved boundaries and high-risk tasks that require human review or intervention?  
4. What is the level of acceptability of the developed prototype in terms of functionality, usability, reliability, security support, and perceived usefulness to its intended users?  
5. To what extent can a bounded agentic prototype provide a feasible and governance-aware model for educational laboratory automation in the context of PCU-Dasmariñas?

   **OBJECTIVES OF THE STUDY**

   	This section presents the general and specific objectives that guide the design and development of RUNA. The general objective establishes the overarching goal of the study, while the specific objectives outline the sequential steps the researchers intend to undertake from identifying system requirements and designing the architecture, to developing the core modules, implementing governance safeguards, and evaluating the developed prototype among its intended users.

   

   

   

   

   **General Objective**

   To design and develop a bounded agentic desktop-based Robotic Process Automation prototype for all PCU-Dasmariñas computer laboratories that integrates attendance monitoring, malware detection, web governance, and guided productivity assistance under a supervised autonomy model.

   ## **Specific Objectives**

1. To identify the functional and non-functional requirements of the proposed system for all PCU-Dasmariñas computer laboratories.  
2. To design a desktop-based system architecture capable of supporting bounded agentic functions such as goal interpretation, approved tool use, short-horizon multi-step execution, task-state tracking, and risk-based escalation.  
3. To develop core modules for attendance-related monitoring, configurable website access control, malware scanning for files and removable media, administrative event monitoring, and guided productivity assistance.  
4. To train or adapt an academic-oriented AI assistant and augment it with RAG using approved institutional and educational sources.  
5. To implement governance-oriented safeguards such as explicit permissions, action boundaries, audit logging, confidence-based escalation, Data Privacy Act compliance controls, and human review for high-risk or irreversible actions.  
6. To train and evaluate machine learning classifiers for threat detection and behavioral anomaly detection using Precision, Recall, and F1 Score   
7. To evaluate the developed prototype in terms of functionality, usability, reliability, and perceived usefulness among its intended users.

   **SCOPE AND LIMITATIONS OF THE STUDY**

   This section defines the boundaries of the study by outlining what is included in the development and evaluation of RUNA, as well as the constraints that govern its implementation. The scope establishes the locale, pilot coverage, and system functions addressed by the proposed platform, while the limitations acknowledge the technical, operational, and developmental constraints inherent to a prototype-scale undergraduate capstone project. 

   

   **Scope of the Study**

   This study covers the design and development of a Windows-based prototype desktop platform for all computer laboratories at Philippine Christian University \- Dasmariñas, located in Dasmariñas, Cavite. The implementation targets all computer laboratories governed by the Information and Communications Technology Center (ICTC) Department, covering the full range of Windows 11 desktop computers connected through a combination of local area network (LAN) and wireless network infrastructure across all laboratory facilities.

   RUNA operates under a server-client architecture wherein a central administrator server hosts the management dashboard, policy engine, audit log aggregation, and AWS cloud integration layer, while individual laboratory computers serve as client endpoints running the local Electron-based agent. Monitoring is conducted through the server’s administrative dashboard, which receives session events, security alerts, and usage telemetry from each client regardless of whether an active student session is in progress, enabling the system to detect unauthorized access, idle machine status, and hardware events even in the absence of a logged-in student account. To support institutional deployment across all laboratory computers, the system shall include a bulk account provisioning feature allowing ICTC administrators to create and configure multiple student or staff accounts simultaneously through CSV import or directory-based enrollment, eliminating the need for manual individual account creation.

   

   The system scope includes attendance-related session monitoring, configurable website access policies, multi-layered local malware scanning for downloads and removable media using ClamAV with automatic virus definition updates via freshclam, machine learning-based behavioral classification, and AWS GuardDuty cloud-assisted threat analysis. The system also provides enhanced administrative reporting covering system usage analytics, security event timelines, malware detection summaries, session attendance histories, and web governance enforcement logs, exportable in structured formats for institutional audit and review. A bounded academic productivity assistant supports low-risk student workflows including file organization and renaming within lab-designated directories, lesson and reading summary generation, guided code explanation, template-based code scaffolding for educational purposes, study-note extraction, and academic reminder setting.

   The proposed bounded agentic component may interpret task goals, select from approved tools, maintain limited task context, and execute low-risk multi-step actions within predefined permissions, escalating requests that are ambiguous, policy-sensitive, privacy-sensitive, or outside the approved academic task taxonomy. The desktop computers serve as primary endpoints for the system’s local agent, built on an Electron and TypeScript-based interface supported by a Python microservice for security operations, with local data stored through SQLite and network connectivity enabling integration with AWS cloud services including Bedrock, GuardDuty, DynamoDB, and CloudWatch for analytics, logging, and AI processing. USB ports on each machine additionally support removable media scanning through ClamAV.

   The study is limited to the proposal, design, prototype development, and initial evaluation phases of the capstone period. It is intended to demonstrate feasibility, supervised autonomy, and governance-aware integration rather than full-scale institutional deployment.

   

   

   **Limitations of the Study**

   The proposed system does not include kernel-level protection, deep packet inspection, multi-operating-system support, or production-grade high availability. Its malware detection capability employs a multi-layered approach combining local ClamAV signature-based scanning with machine learning-based behavioral classification and cloud-assisted GuardDuty monitoring. However, the machine learning models are prototype-scale classifiers trained on available labeled datasets and are not equivalent to production antivirus engines.

   The productivity assistant will not be granted unrestricted autonomy. Instead, its operation will be bounded by predefined permissions, available tools, confidence thresholds, retrieval quality, and escalation triggers. Low-risk tasks within the approved academic support taxonomy may be executed autonomously, but high-risk, ambiguous, policy-sensitive, or irreversible actions will require human confirmation or administrator review. The assistant is not intended to replace expert instruction or produce open-ended unsourced content; it is designed to generate responses grounded in approved academic references and institutional documents.

   With respect to compliance with Republic Act 10173 (Data Privacy Act of 2012), the system’s audit logs, while comprehensive in capturing user and administrator activities for accountability purposes, are subject to strict access controls to prevent unauthorized inspection or misuse. Audit log access is restricted exclusively to authenticated administrators with role-based authorization, and all logs are stored through immutable CloudTrail records that cannot be altered or deleted by any user, including administrators. To prevent DPA violations arising from the audit capability itself, the system implements data minimization principles, logging only the activity type, timestamp, account identifier, and outcome rather than personal content. Administrators are also required to acknowledge a data handling agreement upon first access to the audit dashboard, and all log exports are subject to institutional data governance review under the ICTC Department’s data privacy officer designation.

   The study is further limited by time, hardware availability, pilot access, institutional permissions, and the technical constraints inherent in undergraduate capstone development. Claims related to long-term organizational transformation, large-scale institutional efficiency gains, or broad sector-wide adoption are therefore outside the scope of this proposal and must be validated through later implementation and empirical study.

   **SIGNIFICANCE OF THE STUDY**

   This study is significant to Philippine Christian University – Dasmariñas as it proposes an integrated model for improving laboratory operations through bounded agentic automation. By combining attendance monitoring, malware protection, website governance, and guided productivity support into a single prototype platform, the study offers the institution a more coherent approach to managing shared academic computing resources.

   For **laboratory administrators** and **ICTC personnel**, the proposed system may reduce dependence on fragmented manual workflows and improve visibility over user sessions, security incidents, and policy enforcement, while providing an institutional reference for introducing supervised AI-enabled systems in a controlled and accountable manner.

   For **students**, RUNA may contribute to a safer and more structured laboratory experience by detecting malware threats, limiting access to risky or distracting websites, and supporting selected academic tasks through bounded AI assistance grounded in approved materials.

   For the **researchers**, the study provides an opportunity to translate competencies in software engineering, cloud computing, and AI into a concrete educational technology application, while contributing to the emerging discussion on how bounded and retrieval-grounded agentic systems may be scoped responsibly for undergraduate development.

   

   

   For **future researchers** and the **academic community**, the study may serve as a preliminary reference on bounded agentic system design in educational laboratories, providing an initial basis for future work on AI governance, laboratory security automation, and supervised autonomy in campus computing environments.

**DEFINITION OF TERMS**  
To provide clarity and ensure a common understanding of key terms used in this study, the following definitions are provided:

1. **Agentic AI:** A form of AI designed to pursue goals through multi-step reasoning and action, often by selecting tools, maintaining context, and adapting to changing information. In this study, the term refers to bounded and supervised agentic behavior within approved laboratory workflows.  
2. **Amazon Web Services (AWS):** A cloud computing platform that provides infrastructure and managed services. In this study, AWS refers to selected cloud services used for analytics, logging, identity-related support, and controlled AI integration.  
3. **Audit Log:** A secure record of system activities, user actions, and administrative events. In this study, it refers to the logs used for accountability, review, and institutional oversight in the RUNA prototype.  
4. **Behavioral Anomaly Detection:** A machine learning-based process that identifies unusual or suspicious patterns in user or system activity. In this study, it refers to the classifier that analyzes session telemetry and usage behavior to flag abnormal laboratory activity.  
5. **Behavioral Telemetry:** System-generated data describing activity patterns such as session duration, website access frequency, or usage trends. In this study, it refers to the non-content activity data used for monitoring and anomaly detection.  
6. **Bounded Autonomy:** A design principle in which an AI system is allowed to act independently within explicitly defined limits, permissions, and risk boundaries. In this study, bounded autonomy means the system may autonomously perform low-risk actions within scope but must escalate sensitive actions for human review.  
     
     
     
7. **ClamAV:** An open-source antivirus engine used to detect malicious files. In this study, it serves as the local malware-scanning component for files, downloads, and removable media.  
8. **Confidence Threshold:** A preset score or decision boundary used by the system to determine whether a task can be handled autonomously or must be escalated. In this study, it refers to the level of certainty required before the system acts without human review.  
9. **Confidence-Based Escalation:** A control mechanism in which an AI system routes uncertain, ambiguous, or high-risk cases to human reviewers instead of acting autonomously. In this study, it refers to the escalation rules used to preserve safety and accountability in the proposed platform.  
10. **Desktop-Based System:** Software designed to operate locally on a computer rather than exclusively through a web browser. In this study, the proposed platform is a Windows-based desktop application for laboratory use.  
11. **Governance-Aware System:** A system designed with rules, oversight, and accountability controls built into its operation. In this study, it refers to RUNA’s integration of permissions, logging, escalation, and policy enforcement.  
12. **GuardDuty:** An AWS security monitoring service for detecting suspicious activity and threats. In this study, it refers to the cloud-assisted analytics component proposed to complement local monitoring and event visibility.  
13. **Guided Academic Assistant:** A bounded AI assistant that supports selected school-related tasks while staying within approved limits. In this study, it refers to the productivity component of RUNA that assists with summaries, code explanation, file organization, and related low-risk academic tasks.  
      
      
      
14. **Human-in-the-Loop:** A design principle in which human users supervise, review, or approve system actions when required. In this study, human-in-the-loop applies particularly to high-risk, ambiguous, or irreversible actions rather than to every low-risk system operation.  
15. **Malware Detection:** The process of identifying malicious or suspicious software artifacts. In this study, it refers primarily to local signature-based scanning with selected cloud-assisted monitoring support.  
16. **Prototype-Scale Classifier:** A machine learning model developed for initial testing and evaluation rather than production deployment. In this study, it refers to the threat detection and behavioral anomaly detection models evaluated using Precision, Recall, and F1 Score.  
17. **Retrieval-Augmented Generation (RAG):** An approach that improves AI outputs by retrieving relevant external sources before generating a response. In this study, it refers to the academic assistant’s use of approved institutional documents and curated educational references to ground its answers.  
18. **Robotic Process Automation (RPA):** The use of software to automate repetitive or rule-based tasks. In this study, RPA refers to the automation of selected laboratory workflows, enhanced by bounded agentic capabilities for contextual and multi-step task execution.  
19. **Supervised Autonomy:** A design approach where an AI system can act independently within limits but remains under human oversight. In this study, it refers to the operating model of RUNA’s agentic and security functions.  
20. **System Usability Scale (SUS):** A standardized instrument for assessing the perceived usability of an interactive system. In this study, SUS may be used to evaluate the usability of the developed prototype.

21. **Threat Detection:** The process of identifying malicious files, suspicious activity, or security risks within a system. In this study, it refers to the combined local, machine learning-based, and cloud-assisted methods used to detect threats in laboratory endpoints.  
22. **Web Governance:** The use of policy and technical controls to regulate website access and online activity in a managed environment. In this study, it refers to configurable website filtering and rule-based access control within the computer laboratory setting.

    **CHAPTER II**

    **REVIEW OF RELATED LITERATURE AND FRAMEWORKS**

    

    **REVIEW OF RELATED LITERATURE**

    This chapter presents a review of local and international literature relevant to the development of RUNA. The reviewed studies are organized across six thematic domains: Robotic Process Automation in educational institutions, agentic AI and bounded autonomy, malware detection and endpoint security, web governance and content filtering, session-based attendance and laboratory monitoring, and task-bounded AI agents in academic settings. The chapter concludes with a synthesis identifying the key gaps in existing literature that the proposed study addresses, followed by the theoretical and conceptual frameworks that underpin the system's design.

    

    **Robotic Process Automation in Educational Institutions**

    Robotic Process Automation (RPA) has progressively moved from enterprise back-office functions into the operational infrastructure of academic institutions. Studies on laboratory and administrative automation in Philippine universities have demonstrated that software-driven management systems can significantly reduce manual overhead in tracking, reporting, and resource coordination. A study on the Computer Laboratory Inventory Management System at Bestlink College of the Philippines (Catalan & Dela Cruz, 2024\) found that integrating automated inventory and session tracking into a single platform reduced administrative processing time and improved accuracy in laboratory resource accountability. Similarly, a development study on the Computer Laboratory Management with Mobile Application (CLMMA) at Our Lady of Fatima University (Corpuz & Reyes, 2023\) demonstrated that LAN-based remote monitoring systems equipped with automated attendance logging and equipment tracking could be evaluated favorably under ISO 

    

    

    9126 quality metrics, establishing a local precedent for evaluating laboratory automation tools against recognized software quality standards.

    Internationally, RPA adoption in education has expanded beyond administrative tasks toward academic process automation. A study on RPA 1.0 for Academic Report Automation (Santos et al., 2026\) demonstrated that rule-based automation could handle repetitive academic reporting workflows with high accuracy, establishing that RPA is viable not only for enterprise environments but for institutionally constrained academic settings. A web-based Computer Laboratory Management Information System developed at Santo Thomas Catholic University (Gentile & Marcos, 2024\) further illustrated that centralized, software-based laboratory management covering scheduling, equipment tracking, and session attendance could be designed for deployment in resource-limited university environments. Collectively, these studies establish that RPA in educational settings is technically viable and institutionally beneficial, but reveal a consistent gap: none integrate multi-module coordination, security intelligence, or AI-assisted governance into a single bounded platform—the precise combination that RUNA proposes.

    **Agentic RAG and Academic Support**

    Retrieval-augmented generation (RAG) has emerged as a practical way to improve the reliability of AI outputs by grounding responses in retrieved external sources rather than relying only on static model training. Exploring the use of retrieval-augmented generation models in higher education: Studies on artificial intelligence-based tutoring and personalized faculty customization (Németh et al., 2025; Wang, 2025\) indicate that retrieval-grounded assistance can improve tutoring quality and personalization when academic responses are tied to relevant source material. In parallel, Automating systematic literature reviews with retrieval-augmented generation: A comprehensive overview (Han et al., 2024\) shows that RAG can also support structured academic workflows by improving source selection, relevance checking, and document-level synthesis.

    

    Agentic RAG extends this approach by combining retrieval with planning, tool use, and iterative refinement. Agentic Retrieval-Augmented Generation: A Survey on Agentic RAG (Singh et al., 2025\) explains that traditional RAG is often constrained by fixed workflows, while Agentic RAG introduces autonomous agents that can dynamically manage retrieval strategies, refine context, and adapt search behavior through reflection, planning, and multi-agent collaboration. This is especially important in educational settings, where LLM Agents for Education: Advances and Applications (Chu et al., 2025\) emphasizes that educational AI systems must address hallucination, overreliance, ethical concerns, and integration with existing institutional ecosystems. These findings support RUNA’s decision to ground its academic assistant in approved institutional documents and curated educational references rather than allowing unrestricted generative output.

    For RUNA, this means the academic assistant is not merely a chatbot with document lookup, but a bounded retrieval-grounded component that can interpret user intent, select appropriate sources, and generate responses within approved academic tasks. This design is consistent with the broader literature showing that RAG in education is most effective when paired with human oversight, source reliability, and clear limits on autonomy. In this study, Agentic RAG therefore serves as the bridge between bounded autonomy and academically grounded assistance.

    

    **Agentic AI and Bounded Autonomy**

    The emergence of agentic AI systems — characterized by goal-directed behavior, tool use, multi-step reasoning, and adaptive action — has introduced new possibilities and governance challenges for institutional deployments. A perspective on the adoption of agentic AI in higher education institutions (Al-Hinai et al., 2026\) emphasized that universities must balance strategic opportunity with institutional challenges such as governance, accountability, and safe deployment, while Agentic artificial intelligence in libraries (Ayinde et al., 2026\) highlighted the relevance of agentic systems in academic service environments. Similarly, Agentic AI ecosystems 

    

    in higher education (Sudarshan et al., 2025\) pointed to the need for coordinated, multi-agent frameworks in learning, teaching, and institutional intelligence.

    A systematic review on the role of agentic AI in shaping a smart future (Wang & Chen, 2025\) identified autonomy, reactivity, proactivity, and social ability as the four foundational attributes of agentic systems, and noted that the responsible deployment of such systems requires explicit scope definitions, permission boundaries, and escalation mechanisms. These attributes map directly onto RUNA’s Agentic Core, which operates on a Perception-Reasoning-Action cycle bounded by predefined permissions and confidence-based escalation rules. In the context of enterprise and institutional AI governance, Governing the Agentic Enterprise (Waber et al., 2026\) argued that the shift from Human-in-the-Loop (HITL) to Human-on-the-Loop (HOTL) governance models requires robust safe-action pipelines, confidence thresholds, and immutable audit trails to ensure accountability without sacrificing operational efficiency. This directly informs RUNA’s escalation design, in which low-risk actions within approved scope are executed autonomously while high-risk, ambiguous, or irreversible actions are routed to administrator review.

    Within the Philippine context, the growing discourse on digital transformation through RPA and AI (Lim & Santos, 2026\) has begun to surface the governance dimensions of deploying agentic systems in local institutional settings, underscoring the timeliness of RUNA as one of the first bounded agentic prototypes to be designed specifically for a Philippine higher education institution. Taken together, these studies suggest that agentic AI in higher education is best understood not as unrestricted automation, but as supervised autonomy operating under defined institutional controls.

    **Malware Detection and Endpoint Security**

    Endpoint security in shared computing environments, particularly those involving removable media, presents a persistent challenge for academic institutions with limited cybersecurity resources. ClamAV, an open-source antivirus engine, is 

    

    widely deployed in such environments due to its zero-licensing cost and active signature database. An empirical performance evaluation conducted by Splunk (Splunk Research Team, 2022\) analyzed ClamAV's detection capability across more than 416,000 malware samples and reported an overall detection rate of approximately 59.94%, with notable variation across malware categories — performing strongest against known Trojans and weakest against newer polymorphic threats. This data is critical to RUNA's security architecture: it directly justifies the hybrid design of local ClamAV scanning supplemented by AWS GuardDuty cloud analytics, as no single-layer signature-based scanner provides sufficient coverage in isolation.

    A study on a Computer Laboratory Monitoring System Using Vision System at Central Philippines State University (Mangubat & Ereño, 2025\) identified USB-borne malware and unauthorized file transfers as among the most prevalent threat vectors in Philippine university computer laboratories, validating the prioritization of removable media scanning in RUNA's malware detection module. Internationally, research on AI agent architectures and real-world security applications (Tang et al., 2025\) highlighted the effectiveness of layered detection models — combining local signature scanning with cloud-assisted behavioral analysis — as a practical and scalable pattern for resource-constrained deployments. These converging findings from local and international sources establish both the threat landscape RUNA addresses and the architectural rationale for its hybrid security design.

    **Web Governance and Content Filtering**

    Web content filtering in educational institutions has evolved from simple URL blacklisting toward contextually aware, policy-driven governance systems. Research on web content filtering trends in K-12 and higher education environments (K-12 Dive Staff, 2025\) documented a shift toward AI-assisted filtering that performs contextual analysis beyond keyword matching, enabling institutions to enforce 

    

    nuanced access policies that adapt to curriculum needs and threat intelligence updates. This trend validates RUNA's configurable web governance module, which implements rule-based access control synchronized with policy updates from the administrator dashboard rather than relying on static blacklists.

    The governance of web access in Philippine educational institutions is further shaped by the Data Privacy Act of 2012 (Republic Act 10173), which imposes obligations on institutions to protect personal information collected through digital systems, including web activity logs. A Philippine legal analysis on data privacy compliance for schools (Respicio, 2026\) established that institutions monitoring student internet activity must implement proportionate data collection practices, maintain data minimization principles, and ensure that monitoring logs are accessible only to authorized personnel. A broader mapping of RA 10173's thirteen data privacy controls to education-specific compliance contexts (The Art Of Service, 2026\) further confirmed that any institutional system collecting session-level behavioral data — such as RUNA's web access logs — must be designed with explicit consent mechanisms, role-based access control, and secure audit trails. These requirements are directly reflected in RUNA's governance architecture, which routes all web monitoring logs through immutable CloudTrail records and restricts dashboard access to authenticated administrators.

    **Session-Based Attendance and Laboratory Monitoring**

    Automated attendance monitoring systems have been a consistent focus of academic system development research, with session-based login/logout tracking emerging as the most practical approach for shared computing environments where biometric infrastructure is unavailable or cost-prohibitive. A development study on a Student Monitoring Attendance System in a Philippine educational context (Dumlao & Villanueva, 2025\) demonstrated that UI/UX-centered attendance platforms with real-time monitoring capabilities could achieve high user acceptance scores when designed with clarity of interface and reliability of session recording as primary 

    

    criteria. This aligns with RUNA's attendance module, which prioritizes low-friction session initiation and accurate timestamped logging over complex authentication mechanisms.

    Internationally, a web-based Student Attendance Management System study (Vazquez & Reyes, 2025\) established that role-based access control, automated session capture, and real-time dashboards represent the minimum viable feature set for attendance systems deployed in multi-user academic computing environments. A cloud-integrated attendance system study (IJRTI, 2025\) further highlighted that the absence of centralized reporting and analytics in traditional attendance tools is a primary driver of administrative inefficiency — a gap that RUNA addresses through its administrator dashboard, which aggregates session data alongside security events and policy logs for unified operational visibility.

    

    **Task-Bounded AI Agents in Academic Settings**

    The application of AI agents to academic productivity support has expanded rapidly with the maturation of large language model (LLM) technologies, but research specifically examining task-bounded agents — those constrained to predefined scope and tool sets — remains comparatively underdeveloped. A comprehensive survey on LLM agents for education (Sun et al., 2025\) established a taxonomy of educational AI agent functions including task planning, tool use, memory management, and explainability, and emphasized that bounded agents operating within explicit workflow constraints demonstrated higher trust scores among student users than open-ended autonomous agents. This finding directly supports RUNA's design decision to constrain its productivity assistant to approved academic support tasks rather than granting unrestricted LLM access.

    Research on artificial intelligence agents in computer-supported collaborative learning environments (Kalyanakrishnan et al., 2026\) further found that semi-autonomous AI agents operating within governance guardrails — including 

    

    

    human oversight triggers and audit logging — produced better learning outcomes and lower incidence of misuse compared to fully autonomous agents deployed without institutional controls. The study's recommendation that AI agents in educational settings be designed with explicit permission scopes, escalation pathways, and administrator override capabilities aligns precisely with RUNA's Human-in-the-Loop architecture, wherein the AI assistant may execute low-risk academic support tasks autonomously but must escalate sensitive, ambiguous, or out-of-scope requests for human review.

    **Synthesis of Literature**

    The reviewed literature, drawn from both Philippine and international sources across six thematic domains, reveals three converging gaps that collectively define the research space RUNA occupies.

    First, a scope gap is evident across the reviewed laboratory management and RPA studies. Existing systems — both local and international — address individual operational functions in isolation: attendance monitoring without security integration, web filtering without governance logging, or malware scanning without AI-assisted triage. No reviewed study was found to integrate session monitoring, web governance, malware detection, and AI-assisted productivity support within a single coordinated platform.

    Second, an agentic deployment gap exists between the theoretical advancement of agentic AI frameworks and their practical application in resource-constrained educational environments. Recent discussions on agentic AI in higher education emphasize governance, accountability, and institutional readiness, while studies on agentic AI in libraries and multi-agent educational ecosystems highlight the need for bounded autonomy and structured oversight. However, no reviewed study was found to implement a bounded agentic system specifically designed for the operational and security demands of a university computer 

    

    

    laboratory, particularly one operating under the hybrid local-cloud architecture that Philippine HEIs may require.

    Third, a local governance gap is present at the intersection of Philippine institutional computing and data privacy compliance. Reviewed Philippine studies on laboratory management systems do not treat RA 10173 compliance as a design constraint, despite the Data Privacy Act and related education-sector guidance requiring proportionate data collection, role-based access control, and secure handling of personal information. This gap exposes a liability in current Philippine academic system development practice that RUNA’s governance-oriented architecture directly addresses.

    Taken together, these three gaps — scope, agentic deployment, and local governance — establish that RUNA does not merely extend existing work but occupies a distinct and underexplored research position: a bounded agentic desktop platform that integrates multi-module laboratory automation, hybrid cloud security, retrieval-grounded academic assistance, and RA 10173-compliant governance controls within a Philippine higher education institution. It is important to note that these gaps are scoped to the literature reviewed within this study; future research may identify adjacent works not captured in the present review.

    **RESEARCH FRAMEWORK**

    

    **THEORETICAL FRAMEWORK**

    RUNA’s theoretical foundation is constructed from five complementary theories and models, each addressing a distinct dimension of the system’s architecture and behavior.

    Parasuraman, Sheridan, and Wickens’ (2000) ten-level model of human interaction with automation remains a useful basis for matching automation intensity to task risk and human accountability. A systematic review of human-in-the-loop (HITL) approaches in artificial intelligence in education (Memarian & Doleck, 2024\) applied automation-level distinctions to classify AI-human interaction patterns in academic systems, concluding that optimal learning and governance outcomes emerge when automation scope is explicitly matched to task sensitivity and human accountability requirements — directly mirroring Parasuraman et al.’s core argument. A further theoretical analysis contrasting HITL and collaborative AI-in-the-loop paradigms (Nguyen et al., 2024\) operationalized automation-level logic across multiple domains, demonstrating that automating low-risk, well-defined tasks while requiring human collaboration for high-stakes decisions produces more robust and accountable AI system behavior. RUNA therefore distributes its modules across different automation levels: the AI productivity assistant operates at Level 3, where the system narrows options and the human selects and executes; the web filtering module operates at Level 4, where the system suggests blocks and the administrator confirms exceptions; malware scanning operates at Level 6, where the system executes automatically and informs the human after; and administrator override remains at Level 1, where the system defers entirely to human control. This distribution ensures that automation is proportionate to risk, allowing routine security 

    

    

    

    

    functions to proceed without friction while keeping governance-sensitive decisions under human control.

    The NIST Cybersecurity Framework 2.0 (2024) provides the structural model for RUNA’s security architecture. The framework’s core functions — Govern, Identify, Protect, Detect, Respond, and Recover — map directly onto RUNA’s security module: governance through explicit permission and escalation policies; asset and session identification through the attendance and hardware telemetry layer; protection through configurable web filtering and access control; detection through ClamAV local scanning and GuardDuty cloud analytics; response through administrator alerts and dashboard notifications; and recovery through immutable CloudTrail audit logs and CloudWatch metrics. Anchoring RUNA’s security design to NIST CSF 2.0 ensures that its prototype-level implementation reflects recognized cybersecurity principles and provides a credible evaluation baseline.

    Lewis and Fowler’s (2014) microservices pattern — which advocates decomposing application functionality into small, independently deployable services communicating over well-defined interfaces — remains relevant to cloud-native system design. A software engineering study on microservices architecture in cloud computing environments (RSIS International, 2025\) confirmed that decomposing applications into independently deployable service units, particularly when integrated with cloud platforms such as AWS, yields measurable improvements in modularity, fault tolerance, and scalability. A further performance analysis of microservices across cloud deployment scenarios (Verma et al., 2022\) demonstrated that asynchronous inter-service communication and independent scalability are the primary advantages of microservices in cloud-hosted applications, reinforcing the rationale for routing RUNA’s computationally intensive functions through AWS managed services rather than the local layer. RUNA applies these principles across a cloud-primary, locally-assisted architecture: the Electron UI and Python security sidecar handle only session state management, basic network operations, and local ClamAV scanning through a local REST API, while AI reasoning, agentic 

    

    automation, policy enforcement, authentication, and audit logging are delegated to AWS managed services — Bedrock for cognitive reasoning, GuardDuty for cloud-assisted threat analysis, DynamoDB for policy and session storage, Cognito for authentication, CloudTrail for immutable audit logging, and CloudWatch for operational metrics. The local layer therefore functions as a lightweight interface and sensor layer rather than an independent processing environment, while higher-order intelligence and governance functions remain cloud-dependent by design.

    Lewis, Perez, Piktus, and colleagues’ Retrieval-Augmented Generation (RAG) framework (2020) provides the theoretical basis for RUNA’s AI knowledge base design. RAG combines a retrieval mechanism — querying a static document store for relevant context — with a generative language model to produce responses grounded in institutional knowledge rather than unconstrained model output. Recent work on retrieval-augmented generation in higher education (Németh et al., 2025.; Wang, 2025\) suggests that retrieval-grounded tutoring and personalized support are more reliable when responses are anchored in approved academic sources, while broader surveys on RAG-based academic workflows (Han et al., 2024\) and agentic RAG (Singh et al., 2025\) show that retrieval can be paired with planning, reflection, and tool use to improve context relevance and task support. RUNA implements this by storing laboratory policies, academic guidelines, and threat category definitions as documents in AWS S3, which are retrieved via Bedrock Knowledge Bases and injected as context into the AI agent’s reasoning pipeline. This design reduces the need for model fine-tuning, lowers inference cost, and allows administrators to update the knowledge base by uploading revised policy documents — a practical advantage in a prototype environment with constrained development resources.

    Recent literature on machine learning development emphasizes that reliable classifiers are produced through a structured lifecycle that includes data collection, preprocessing, feature extraction or feature engineering, model selection, training and validation, evaluation, and eventual deployment (Crespí, 2025; Label Your Data, 2026; Lumenalta, 2025). Other lifecycle guides further note that raw data must be 

    

    cleaned, transformed, and split before training to reduce bias and instability, while classification tasks with class imbalance or asymmetric false-positive and false-negative costs are commonly evaluated using Precision, Recall, and F1 Score (Scribd, 2026; Towards Data Science, 2020; Talentica, 2025). RUNA applies this lifecycle to its threat detection and behavioral anomaly detection modules by preparing labeled datasets, extracting relevant features from security and session telemetry, training prototype-scale classifiers, validating their performance, and evaluating them using Precision, Recall, and F1 Score before integrating them into the security pipeline. This framing positions the machine learning component as a supervised, prototype-scale classification workflow rather than a foundation-model training effort or a model-distillation pipeline.

    ![][image1]

    *Figure 2.1: Theoretical Framework Diagram*

    **CONCEPTUAL FRAMEWORK**

    

    The conceptual framework of this study is structured around an enhanced Input-Process-Output-Evaluation (IPO-E) progression, explicitly adapted to govern an agentic system within an educational environment. As illustrated in Figure 2.2, the framework transitions linearly from foundational resources to analytical processing, culminating in the deployment of the RUNA prototype and its subsequent empirical evaluation.

    ![][image2]

    *Figure 2.2: Conceptual Framework Diagram*

    **1\. Knowledge and Resource Requirements (Inputs)**

    This initial phase establishes the technical constraints, baseline parameters, and data repositories required to inform the system's execution environment. It encompasses the Hardware and Operating System constraints of the target PCU–Dasmariñas computer laboratories (Windows-based client machines) along with the core Software dependencies (the Electron UI framework, Python runtime 

    

    environment, and ClamAV local binaries). At the data layer, this phase introduces institutional computer lab guidelines, curated academic literature to feed the Retrieval-Augmented Generation (RAG) knowledge base, and labeled security datasets necessary for training the prototype-level behavioral threat detection models.

    

    **2\. Requirements Analysis (Process)**

    In this stage, the gathered inputs are systematically analyzed against the live operational environment of the computer laboratories. This process involves mapping physical hardware-level event sensing (such as USB insertions, network socket connections, and user file modifications) to the agent’s internal logic. A critical component of this analysis is mapping local machine hardware specifications to performance demands, determining which low-risk tasks are processed locally by the Python engine and which computationally heavy tasks are delegated asynchronously to the cloud. Finally, this phase mathematically structures the agent's workflow by defining the explicit thresholds of bounded autonomy, ensuring a hard boundary for human-in-the-loop escalation.

    

    **3\. The Developed System \- RUNA (Output)**

    The direct output of the process phase is the functional implementation of RUNA (Agentic Robotic Process Automation System for Malware Detection and Security with Intelligent Process Automation). The platform unifies previously fragmented laboratory management processes into four core software pillars:

1. Session and Attendance Monitoring: Managing automated user logins, session durations, and state logging.  
2. Web Access Governance: Enforcing institutional blacklists and domain filtering policies.  
3. Multi-Layer Malware Scanning: Orchestrating fast local ClamAV directory scans alongside cloud-assisted anomaly detection.

   

   

4. RAG Productivity Assistant: Providing bounded academic support anchored exclusively in approved repository contents.

   

   **4\. Evaluation**

   The final phase measures the overall technical validity and operational success of the deployed prototype. The internal machine learning classification pipeline is rigorously validated using standard data science performance metrics—specifically Precision, Recall, and the F1 Score—to confirm the accuracy of threat and behavioral anomaly detection. Concurrently, the system is evaluated on its architectural feasibility within the PCU–Dasmariñas infrastructure, validating whether it successfully provides complete administrative visibility and dependable, bounded laboratory automation without exhausting local hardware resources.

   **Software Algorithms Used**

   

   **Algorithm 1: BDI-Based Agentic Reasoning and Escalation**

   UNA’s core decision logic follows the Belief-Desire-Intention (BDI) agent cycle. Upon receiving an input event — whether a student request, a USB mount, a web access attempt, or an administrator command — the agent updates its belief state by querying current session context, active policies from DynamoDB, relevant knowledge base entries via RAG, and the output of the behavioral anomaly detection model. The behavioral anomaly model classifies the active session as normal or anomalous using session telemetry features such as session duration, URL access frequency, website category sequences, time-of-day patterns, and account type, and anomalous classifications raise the session risk level before any autonomous action is approved.

   

   

   

   

   The agent then evaluates whether the requested action falls within its approved tool set and confidence threshold. If the action is classified as low-risk and within scope, such as scanning a newly mounted USB, blocking a URL on the active blacklist, or logging a session event, the agent forms an intention and executes the action autonomously, logging it to CloudTrail. If the action falls below the confidence threshold, is flagged as high-risk by policy rules, or requires access to tools outside the approved set, the agent suspends intention formation, generates a human-readable escalation summary, and routes the request to the administrator review queue. This cycle repeats for each discrete input event, maintaining short-horizon task context in SQLite between steps.

   

   **Algorithm 2: ClamAV Hybrid Scanning Pipeline**

   When a file download or USB mount event is detected by the hardware telemetry layer, the Python security sidecar initiates a multi-phase scanning pipeline. Before scanning, the system runs freshclam to update the local ClamAV signature database so that local definitions remain current. In Phase 1, the file or device is submitted to ClamAV for signature-based scanning; because ClamAV has known detection limits, a clean result at this stage is treated as provisional clearance rather than final confirmation.

   Between Phase 1 and Phase 2, a Random Forest threat classifier evaluates file-related behavioral features such as file extension category, USB event type, ClamAV confidence flag, file size range, and scan timestamp pattern. If the classifier predicts malicious activity with sufficient confidence, the system quarantines the file immediately and logs the result for review. If the classifier predicts suspicious activity, Phase 2 is escalated with higher priority; if it predicts benign activity, Phase 2 proceeds normally.

   In Phase 2, file metadata and hash values are forwarded asynchronously to AWS GuardDuty for cloud-assisted behavioral and threat-intelligence analysis. If any phase returns a positive detection, the system quarantines the file or blocks the 

   

   device, generates an alert on the administrator dashboard, and logs the full metadata to CloudTrail. If all phases return clean results, the file or device is cleared and the provisional clearance is upgraded to confirmed. This layered process compensates for the known limitations of single-engine signature scanning.

   **Algorithm 3: RAG Knowledge Base Retrieval for Productivity Assistant**

   When a student submits a task request to the productivity assistant, the agent first classifies the request against its approved academic task taxonomy, which includes file organization and renaming within lab-designated directories, lesson and reading summary generation, guided code explanation, template-based code scaffolding for educational purposes, study-note extraction, document summarization within session scope, and academic reminder setting. If the request falls outside the approved taxonomy, is ambiguous, or is policy-sensitive, it is immediately escalated without retrieval.

   For approved requests, the agent generates a semantic query and submits it to Bedrock Knowledge Bases, which performs vector similarity search over the S3-hosted policy and academic guideline documents. The top-ranked passages are injected into the prompt alongside the student’s request and the current session state, and the generative model produces a response grounded in institutional knowledge. The response is returned through the Electron UI, while all retrieval queries, retrieved passages, and generated responses are logged to DynamoDB for administrator review. This keeps the assistant auditable and bounded by institutional policy.

   **Algorithm 4: Random Forest Classification for Security Scoring**

   RUNA uses two Random Forest classifiers as supporting intelligence layers inside the agentic pipeline. The first model supports threat classification in the hybrid scanning pipeline, while the second supports behavioral anomaly detection in the BDI belief update cycle. Both models are trained on labeled datasets and evaluated using 

   

   

   Precision, Recall, and F1 Score, with F1 Score serving as the primary metric because the datasets are expected to be imbalanced.

   The threat model classifies file and USB events into benign, suspicious, or malicious categories based on tabular event features. The behavioral model classifies session activity as normal or anomalous based on telemetry features such as duration, access frequency, and time-of-day pattern. Their output scores are also used to calibrate confidence thresholds for escalation, so that predictions below the validation threshold are forwarded to the administrator review queue rather than acted on autonomously.

   

   **RESOURCES**

   This section details the hardware and software resources required for the development, deployment, and operation of RUNA: Agentic Robotic Process Automation for Integrated Malware Detection, Security Governance, and Intelligent Process Automation in the Philippine Christian University – Dasmariñas Computer Laboratories.

   

   **SOFTWARE REQUIREMENTS**

   	The system is developed using Windows 11 as the target operating system, Visual Studio Code as the primary integrated development environment, and Node.js as the runtime environment for local agent orchestration. The desktop application is built on Electron with TypeScript and React for the user interface layer, while a Python microservice handles security operations, malware scanning, and AWS service integration. ClamAV serves as the open-source antivirus engine for local signature-based scanning of downloaded files and removable media, with SQLite providing local database storage for session data, policy cache, and task-state management. For cloud-supported operations, the system integrates with AWS Bedrock for cognitive reasoning and AI inference, AWS GuardDuty for cloud-assisted threat detection, AWS DynamoDB for policy and session storage, 

   

   AWS Cognito for role-based access control, and AWS CloudWatch and CloudTrail for operational monitoring and immutable audit logging. The agentic reasoning pipeline is orchestrated through LangChain, with scikit-learn supporting the machine learning components for threat classification and context-aware decision making.

   

   **HARDWARE REQUIREMENTS**

   	During development, the system is being built and tested on a workstation equipped with an Intel Core i5 processor, 8 GB of RAM, and 256 GB SSD storage running Windows 11\. For pilot deployment, RUNA requires a minimum of an Intel Core i3 processor or equivalent, 4 GB of RAM with 8 GB recommended, and at least 20 GB of available local storage to support the Electron-based desktop application and Python microservice components. Each endpoint must have at least one available USB port to support removable media scanning through ClamAV, and a stable internet connection is required for integration with AWS cloud services including Bedrock, GuardDuty, and CloudTrail. The pilot deployment covers approximately 10 to 20 functional laboratory computers across all laboratories in PCU – Dasmariñas.	

**CHAPTER III**  
 **RESEARCH METHODOLOGY**

**RESEARCH METHOD USED**  
	This study employs **developmental research** as its primary methodology because it focuses on the design, development, and evaluation of a functional software prototype. Developmental research is appropriate for studies that aim to produce a tangible system or product and assess its effectiveness within a defined context. The study does not merely describe an existing condition; instead, it actively intervenes by constructing a working solution to the fragmented and manual laboratory management processes currently experienced at Philippine Christian University – Dasmariñas.  
Within this framework, the **Software Development Life Cycle** (SDLC) is adopted as the overall development approach, specifically using the **iterative model**. The iterative model allows RUNA to be developed through repeated cycles of planning, design, implementation, testing, evaluation, and refinement, which is suitable for a bounded agentic system where governance controls, escalation rules, and task boundaries may need adjustment based on user feedback and observed performance. Each cycle produces an improved version of the prototype until the system is refined enough for final evaluation.

![][image3]  
*Figure 3.1: Iterative SDLC Methodology*

Figure 3.1 illustrates the iterative SDLC methodology used in this study, showing the cyclical flow from Planning through Analysis & Design, Implementation, Testing, and Evaluation, before proceeding to Deployment.

**POPULATION FRAME AND SAMPLE SCHEME**	  
	The population of this study consists of the personnel of the Information and Communications Technology Center (ICTC) Department of Philippine Christian University – Dasmariñas who are directly responsible for governing and managing the selected computer laboratories in the New Academic Building. The total population is approximately 5 to 20 personnel. Since the population is relatively small and all members are directly involved in the governance and administration of the laboratories that RUNA is designed to support, total enumeration will be employed as the sampling scheme. This means that all available ICTC personnel will be included as respondents to ensure that the evaluation reflects the complete perspective of the intended users.

**DESCRIPTION OF THE RESPONDENTS**  
The respondents of this study are the personnel of the Information and Communications Technology Center (ICTC) Department of Philippine Christian University – Dasmariñas who are directly responsible for governing and managing the selected computer laboratories in the New Academic Building. They are the primary users and evaluators of the proposed system because they are most familiar with the current laboratory management processes, security concerns, and operational requirements that RUNA is designed to address. Their participation in each evaluation cycle ensures that the feedback gathered is technically informed, relevant, and grounded in actual institutional practice.

**MACHINE LEARNING DEVELOPMENT PROCEDURE**  
	In addition to the iterative SDLC used for system development, the machine learning components of RUNA follow a structured machine learning lifecycle consisting of data collection, preprocessing, feature engineering, dataset splitting, model training, validation, and evaluation. The threat classification and behavioral anomaly detection models are trained on labeled security and session telemetry data extracted from the system’s operational environment, then validated using held-out data before final evaluation. Model performance is measured using Precision, Recall, and F1 Score because these metrics are appropriate for classification tasks where false positives and false negatives have different operational costs. The resulting models are integrated into the prototype only after their performance meets the study’s usability and governance requirements.

**RESEARCH INSTRUMENTS USED**  
	The primary research instrument of this study is the System Usability Scale (SUS), a standardized questionnaire developed by John Brooke (1996) for assessing 

the perceived usability of a system. It consists of ten items rated on a five-point Likert scale, ranging from Strongly Disagree to Strongly Agree. The SUS will be administered to the ICTC Department personnel after each SDLC iteration to gather structured feedback on the system’s usability, clarity, and ease of use. The scores will then be converted into a standardized scale from 0 to 100 and interpreted using the established SUS rating categories.

**DATA GATHERING PROCEDURE**

	The data gathering procedure of this study will follow the SDLC iterative model and will be conducted in the following manner. First, the researchers will secure the necessary permissions from the administration of Philippine Christian University – Dasmariñas and the ICTC Department to conduct the study within the selected computer laboratories in the New Academic Building. This includes obtaining consent from the relevant institutional authorities prior to any system demonstration or evaluation activity.

Second, the researchers will present the initial iteration of the RUNA prototype to the ICTC Department personnel. A structured demonstration of the system’s core modules, including attendance-related session monitoring, configurable website access control, local malware scanning, administrative event visibility, and the guided productivity assistant, will be conducted so that respondents can fully understand the system before evaluation. The System Usability Scale (SUS) questionnaire will then be administered to gather structured feedback on the first prototype iteration.

Third, the feedback and SUS scores gathered from the first evaluation round will be analyzed and used to identify areas for improvement. Necessary refinements will then be implemented, including adjustments to the interface, workflows, governance safeguards, and system responses where needed. 

Fourth, the improved prototype will be presented again to the same ICTC Department respondents for the next evaluation cycle, and the SUS questionnaire will 

be administered once more. This iterative process will continue until the prototype satisfies the study objectives and is ready for final assessment.

**STATISTICAL TREATMENT OF DATA**

	The data gathered from the System Usability Scale (SUS) questionnaire will be analyzed using the standard SUS scoring methodology. Each respondent's SUS score will be calculated by first converting the raw Likert responses into a score contribution per item — for odd-numbered items, the score contribution is the scale position minus one, while for even-numbered items, the score contribution is five minus the scale position. The sum of all ten item contributions is then multiplied by 2.5 to produce a final SUS score ranging from 0 to 100\.

The individual SUS scores of all respondents will then be averaged to produce a mean SUS score for each evaluation cycle. These mean scores will be interpreted using the adjective rating scale shown in Table 1, where higher scores indicate better usability. The mean SUS scores from successive iterations will be compared to determine the degree of improvement achieved through the SDLC iterative refinement process. This comparison will provide an empirical basis for assessing the usability progress of the developed system across development cycles.

| SUS Scores | Adjective Reading |
| :---: | :---: |
| 85.0 – 100.0  | Excellent  |
| 72.5 – 84.9  | Good  |
| 52.5 – 72.4  | Okay  |
| 35.0 – 52.4 | Poor  |
| 0.0 – 34.9 | Awful  |

*Table 1\. Adjective Rating Scale for SUS Score Interpretation (Bangor et al., 2009\)*

**CALENDAR OF ACTIVITIES**	   

**![][image4]**  
> > > > > >     *Table 2: Gantt Chart of Activities*

The Gantt chart presents the phases of the Iterative SDLC methodology followed in the study. The project commenced with the initial planning and the requirements gathering and analysis, before proceeding to system design, development and implementation, and testing, while evaluation and refinement are scheduled as succeeding activities for the next iteration.

**REFERENCES**

Al-Hinai, Y. S., Tarhini, A., Al-Sharafi, M., & Aman, W. (2026). A perspective on the adoption of Agentic AI in Higher education institutions: Strategic opportunities and institutional challenges. IFIP advances in information and communication technology (pp. 169–182). https://doi.org/10.1007/978-3-032-16775-0\_11  
Ayinde, L., Ebiefung, R., & Oladokun, B. D. (2026). Agentic Artificial intelligence in Libraries: Implications for academic libraries and future research. Library Hi Tech News, 43(3), 52–55. https://doi.org/10.1108/lhtn-01-2026-0010  
Bangor, A., Kortum, P., & Miller, J. (2009). Determining what individual SUS scores mean: Adding an adjective rating scale. Journal of Usability Studies, 4(3), 114–123.  
Brooke, J. (1996). SUS: A quick and dirty usability scale. In P. W. Jordan, B. Thomas, B. A. Weerdmeester, & I. L. McClelland (Eds.), Usability evaluation in industry (pp. 189–194). Taylor & Francis.  
Catalan, R. M., & Dela Cruz, A. P. (2024). Computer laboratory inventory management system of Bestlink College of the Philippines. AARESEARCHINDEX Journal of Multidisciplinary   
Research. https://ojs.aaresearchindex.com/index.php/aasgbcpjmra/article/view/13359  
Corpuz, J. T., & Reyes, M. L. (2023). Computer laboratory management with mobile application (CLMMA). Our Lady of Fatima University. Academia.edu. https://www.academia.edu/98715647  
Crespí, A., Mesquida, A. L., Monserrat, M., & Mas, A. (2025). Lifecycle models in machine learning development. https://doi.org/10.1111/exsy.70029  
Dumlao, F. R., & Villanueva, K. S. (2025). Development of a student monitoring attendance system. LGJDXCN Asia Academic Journal. https://lgjdxcn.asia/admin/pdf\_files/V191803-2025.pdf

Gentile, R., & Marcos, J. (2024). Web-based computer laboratory management information system. Santo Thomas Catholic University. Sorak Gem Intelektual. https://sorakgemaintelektual.com/jurnal/index.php/imun/article/download/122/76/340  
Han, B., Susnjak, T., & Mathrani, A. (2024). Automating Systematic Literature Reviews with Retrieval-Augmented Generation: A Comprehensive Overview. Applied Sciences, 14(19), 9103\. https://doi.org/10.3390/app14199103  
International Organization for Standardization. (2023). ISO/IEC 25010:2023 — Systems and software engineering: Systems and software quality requirements and evaluation (SQuaRE) — Product quality model. ISO. https://www.iso.org/standard/78176.html  
Kalyanakrishnan, S., & team contributors. (2026). Artificial intelligence agents in computer-supported collaborative learning. Computers & Education: Artificial Intelligence. ScienceDirect. https://www.sciencedirect.com/science/article/pii/S2666920X2600041X   
K12 Dive Staff. (2025, January 12). 6 web content filtering trends improving cybersecurity and safety in K-12 schools. K12 Dive. https://www.k12dive.com/spons/6-web-content-filtering-trends-improving-cybersecurity-and-safety-in-k-12-s/735727/  
Lewis, J., & Fowler, M. (2014). Microservices: A definition of this new architectural term. https://www.computer.org/csdl/magazine/so/2017/01/mso2017010091/13rRUxCitHv  
Lewis, P., Perez, E., Piktus, A., Petroni, F., Karpukhin, V., Goyal, N., Küttler, H., Lewis, M., Yih, W., Rocktäschel, T., Riedel, S., & Kiela, D. (2020). Retrieval-augmented generation for knowledge-intensive NLP tasks. Advances in Neural Information Processing Systems, 33, 9459–9474. https://arxiv.org/abs/2005.11401

Lim, C. A., & Santos, R. B. (2026). Digital transformation through robotic process automation and artificial intelligence in the Philippine context. \[Facebook institutional post, MIMA Main Page\]. https://www.facebook.com/miamainpage/posts/1322  
Mangubat, P. J., & Ereño, D. L. (2025). Computer laboratory monitoring system using vision system. Central Philippines State University Moises Padilla. Scribd Academic Repository. https://www.scribd.com/document/708776177/Doc1-thesis-1  
Memarian, B., & Doleck, T. (2024). Human-in-the-loop in artificial intelligence in education: A review and entity-relationship (ER) analysis. Computers in Human Behavior: Artificial Humans, 2(1), Article 100053\.  https://doi.org/10.1016/j.chbah.2024.100053  
National Institute of Standards and Technology. (2024). NIST cybersecurity framework 2.0. U.S. Department of Commerce. https://doi.org/10.6028/NIST.CSWP.29  
Németh, R., Tátrai, A., Szabó, M., Zaletnyik, P. T., & Tamási, Á. (2025). Exploring the use of retrieval-augmented generation models in higher Education: A pilot study on artificial intelligence-based tutoring. Social Sciences & Humanities Open, 12, 101751\. https://doi.org/10.1016/j.ssaho.2025.101751  
Nguyen, A., & colleagues. (2024, December 17). Human-in-the-loop or AI-in-the-loop? Automate or collaborate? arXiv. https://arxiv.org/abs/2412.14232  
Okonkwo, E., & Raj, S. (2025). Microservices architecture in cloud computing: A software engineering perspective. International Journal of Research and Innovation in Social Science (RSISINTERNATIONAL). https://rsisinternational.org/journals/ijriss/articles/microservices-architecture-in-cloud-computing-a-software-engineering-perspective/

Respicio, A. (2026, January 19). Data privacy compliance for schools: Protecting student personal information online. Respicio.ph. https://www.respicio.ph/commentaries/data-privacy-compliance-for-schools-protecting-student-personal-information-online  
Santos, M. G., Cruz, J. R., & Bautista, L. P. (2026). RPA 1.0 for academic report automation. Scribd/ACM Academic Repository. https://www.scribd.com/document/932110008/Coreopsis-ACM  
Singh, A., Ehtesham, A., Kumar, S., Khoei, T. T., & Vasilakos, A., V. (2025, January 15). Agentic Retrieval-Augmented Generation: A survey on Agentic RAG. arXiv.org. https://arxiv.org/abs/2501.09136  
Splunk Research Team. (2022, November 27). How good is ClamAV at detecting commodity malware? Splunk Security Blog. https://www.splunk.com/en\_us/blog/security/how-good-is-clamav-at-detecting-commodity-malware.html  
Sudarshan, V. K., Sisodia, A., Ramachandra, R. A., Batra, S., & Leng, J. C. L. (2026, May 14). Agentic AI Ecosystems in Higher Education: A Perspective on AI Agents to Emerging Inclusive, Agentic Multi-Agent AI Framework for Learning, Teaching and Institutional Intelligence. arXiv.org. https://arxiv.org/abs/2605.14266  
Sun, Y., Zhang, H., & colleagues. (2025). LLM agents for education: Advances and applications. Findings of the Association for Computational Linguistics: EMNLP 2025\. https://aclanthology.org/2025.findings-emnlp.743.pdf  
Tang, R., & colleagues. (2025). AI agents: Evolution, architecture, and real-world applications. arXiv. https://arxiv.org/html/2503.12687v1  
TheArtOfService. (2026). Philippines Data Privacy Act (RA 10173\) for education: Compliance frameworks and institutional controls. TheArtOfService Knowledge Base. https://theartofservice.com/frameworks/philippines-data-privacy-act-ra-10173/industry/education

Vazquez, D., & Reyes, A. (2025). Web-based student attendance management system. International Research Journal of Modernization in Engineering Technology and Science (IRJMETS). https://www.irjmets.com/upload\_newfiles/irjmets70500125547/paper\_file/irjmets70500125547.pdf  
Verma, R., & colleagues. (2022). Performance analysis of microservices architecture in cloud computing environments. International Journal of Research in IT and Management (IJRITCC). https://ijritcc.org/index.php/ijritcc/article/view/10745  
Waber, T., & colleagues. (2026, March 19). Governing the agentic enterprise: A new operating model for autonomous AI at scale. California Management Review. https://cmr.berkeley.edu/2026/03/governing-the-agentic-enterprise-a-new-operating-model-for-autonomous-ai-at-scale/  
Wang, K. S. (2025). Transforming student support with AI : a retrieval-based generation framework for personalized support and faculty customization. cIRcle (University of British Columbia). https://doi.org/10.14288/1.0448690  
Wang, F., & Chen, L. (2025). The role of agentic AI in shaping a smart future: A systematic review. AI and Society Open Access. ScienceDirect. https://www.sciencedirect.com/science/article/pii/S259000562500026