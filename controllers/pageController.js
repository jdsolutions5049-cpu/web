const courseCatalog = [
  { name: 'Python Programming', category: 'Programming', icon: 'bi-code-slash', description: 'Learn Python syntax, variables, data types, loops, functions, collections, and file handling, then explore object-oriented programming and error handling. Guided exercises and small projects help you practise writing programs and automation scripts.' },
  { name: 'Java Programming', category: 'Programming', icon: 'bi-braces', description: 'Build a Java foundation through syntax, data types, control flow, arrays, and strings. Explore object-oriented programming, collections, exceptions, and file handling through practical exercises and application-building fundamentals.' },
  { name: 'C Programming', category: 'Programming', icon: 'bi-terminal', description: 'Study program structure, operators, input and output, decision statements, loops, functions, arrays, strings, pointers, memory, structures, and file handling. Regular practice develops programming logic and problem-solving skills.' },
  { name: 'C++', category: 'Programming', icon: 'bi-cpu', description: 'Explore C++ fundamentals and object-oriented programming, including classes, objects, constructors, inheritance, and polymorphism. Practise with pointers, references, memory, file handling, and coding problems.' },
  { name: 'SQL', category: 'Data & Analytics', icon: 'bi-database', description: 'Learn relational database concepts, create and update records, and write queries using filtering, sorting, grouping, and aggregate functions. Practical exercises introduce joins, subqueries, constraints, and database design.' },
  { name: 'Power BI', category: 'Data & Analytics', icon: 'bi-bar-chart-line', description: 'Learn to import and clean data, build data models and relationships, create visuals, and design interactive reports. Practical work introduces DAX calculations and ways to present business insights.' },
  { name: 'Web Development', category: 'Web & Quality', icon: 'bi-globe2', description: 'Build modern websites with HTML, CSS, and JavaScript. Learn responsive layouts, forms, user input, and APIs, then apply the concepts by creating and publishing web pages.' },
  { name: 'AI & Machine Learning', category: 'Data & Analytics', icon: 'bi-robot', description: 'Explore how machine learning uses data, including dataset preparation, supervised and unsupervised learning, and model evaluation. Guided exercises introduce practical applications such as prediction and classification.' },
  { name: 'Data Analysis', category: 'Data & Analytics', icon: 'bi-graph-up-arrow', description: 'Learn to collect, clean, explore, and interpret data using tools such as Excel and Python. Practise basic statistics, pattern finding, and communicating results with charts and summaries.' },
  { name: 'Software Testing', category: 'Web & Quality', icon: 'bi-check2-square', description: 'Study software development and testing lifecycles, manual testing, test cases, scenarios, defect reporting, and QA workflows. Practical exercises introduce test reports and commonly used testing tools.' },
  { name: 'AutoCAD', category: 'Engineering Design', icon: 'bi-rulers', description: 'Learn the AutoCAD interface, drawing tools, precise 2D drafting, layers, dimensions, annotations, blocks, and layouts. Guided practice introduces 3D modelling and preparing drawings for sharing.' },
  { name: 'SolidWorks', category: 'Engineering Design', icon: 'bi-box', description: 'Practise sketching, creating 3D parts, building assemblies, and preparing engineering drawings with dimensions. The course introduces practical modelling and mechanical design concepts.' },
  { name: 'CATIA', category: 'Engineering Design', icon: 'bi-gear-wide-connected', description: 'Explore the CATIA interface, workbenches, sketching, constraints, 3D part design, and assembly concepts. Step-by-step practice introduces structured product modelling and drawings.' }
];
const courses = courseCatalog.map(course => course.name);
const courseDetails = {
  'Python Programming': { slug: 'python-programming', heading: 'Learn Python. Build Skills. Create Real Solutions.', summary: 'Build a strong programming foundation through practical Python exercises, guided projects, and problem-solving.', audience: 'Beginners, college students, graduates, aspiring developers, and professionals who want practical programming skills.', topics: ['Python syntax, variables, data types, and operators', 'Conditional statements, loops, and functions', 'Lists, tuples, dictionaries, sets, and strings', 'File handling, exceptions, and modules', 'Object-oriented programming fundamentals', 'Hands-on coding exercises and guided projects'] },
  'Java Programming': { slug: 'java-programming', heading: 'Master Java Fundamentals Through Practical Coding.', summary: 'Learn Java programming in Pune with object-oriented concepts, coding practice, and application-building fundamentals.', audience: 'Students, beginners, aspiring software developers, and learners who want to understand object-oriented programming.', topics: ['Java setup and program structure', 'Variables, data types, operators, and control flow', 'Classes, objects, inheritance, and polymorphism', 'Arrays, strings, collections, and exception handling', 'Basic file handling and debugging', 'Practice programs and guided application exercises'] },
  'C Programming': { slug: 'c-programming', heading: 'Build Strong Programming Logic with C.', summary: 'Build programming fundamentals with a C course covering logic, control statements, functions, arrays, pointers, and practice.', audience: 'Engineering students, beginners, computer-science learners, and anyone building a programming foundation.', topics: ['Program structure, variables, constants, and data types', 'Operators, input/output, and control statements', 'Loops, functions, and recursion basics', 'Arrays and strings', 'Pointers and structures fundamentals', 'Debugging and problem-solving exercises'] },
  'C++': { slug: 'cpp-programming', heading: 'Learn C++ Through Concepts, Code, and Practice.', summary: 'Learn C++ programming with practical exercises in syntax, object-oriented programming, functions, classes, and problem-solving.', audience: 'Students, beginners, and aspiring developers who want to learn C++ or strengthen object-oriented programming skills.', topics: ['C++ syntax, variables, data types, and operators', 'Conditions, loops, functions, and arrays', 'Classes, objects, constructors, and inheritance', 'Polymorphism and encapsulation fundamentals', 'Pointers and memory concepts', 'Coding exercises and mini-project practice'] },
  SQL: { slug: 'sql', heading: 'Turn Data into Answers with SQL.', summary: 'Learn SQL in Pune: database basics, queries, joins, filtering, aggregation, and data management through practical exercises.', audience: 'Students, aspiring data analysts, software learners, and professionals who need database-querying skills.', topics: ['Relational database concepts and table design basics', 'SELECT, WHERE, ORDER BY, and DISTINCT', 'Aggregate functions, GROUP BY, and HAVING', 'Joins and subqueries', 'INSERT, UPDATE, and DELETE fundamentals', 'Query practice using sample datasets'] },
  'Power BI': { slug: 'power-bi', heading: 'Create Clear, Interactive Business Dashboards.', summary: 'Learn Power BI in Pune with data preparation, modelling, DAX basics, interactive dashboards, and business-reporting practice.', audience: 'Students, analysts, business users, and professionals interested in reporting and business intelligence.', topics: ['Power BI interface and data connections', 'Data cleaning and transformation with Power Query', 'Data relationships and modelling basics', 'Visuals, filters, slicers, and report layout', 'DAX measures and calculated-column fundamentals', 'Dashboard-building exercises and report presentation'] },
  'Web Development': { slug: 'web-development', heading: 'Design, Develop, and Launch Better Websites.', summary: 'Learn web development in Pune with HTML, CSS, JavaScript, responsive design, and practical website-building exercises.', audience: 'Students, beginners, aspiring web developers, freelancers, and professionals who want to build websites.', topics: ['HTML page structure and semantic elements', 'CSS styling, layouts, and responsive design', 'JavaScript fundamentals and DOM interaction', 'Forms, navigation, and basic validation', 'Mobile-friendly design and browser testing', 'Website projects and deployment fundamentals'] },
  'AI & Machine Learning': { slug: 'ai-machine-learning', heading: 'Explore AI and Machine Learning with Practical Learning.', summary: 'Explore AI and machine learning in Pune with data preparation, model concepts, Python practice, and guided beginner projects.', audience: 'Students, graduates, programmers, and professionals who want an introduction to AI and machine learning.', topics: ['AI and machine-learning concepts and use cases', 'Python foundations for data work', 'Data preparation and exploratory analysis', 'Supervised and unsupervised learning fundamentals', 'Model training, evaluation, and common metrics', 'Guided experiments or beginner-level projects'] },
  'Data Analysis': { slug: 'data-analysis', heading: 'Turn Raw Data into Meaningful Insights.', summary: 'Learn data analysis in Pune with data cleaning, spreadsheets, SQL, visualisation, and practical insights from datasets.', audience: 'Students, graduates, aspiring analysts, and professionals who want to improve data interpretation and reporting skills.', topics: ['Data types, data quality, and analysis workflow', 'Data cleaning and preparation', 'Spreadsheet analysis and formulas', 'SQL fundamentals for retrieving data', 'Charts, visualisation, and communicating insights', 'Practical analysis exercises using sample datasets'] },
  'Software Testing': { slug: 'software-testing', heading: 'Build Quality into Every Software Experience.', summary: 'Learn software testing in Pune with test cases, defect reporting, SDLC, STLC, test planning, and quality-assurance practice.', audience: 'Students, graduates, aspiring QA testers, and professionals interested in software quality assurance.', topics: ['Software development and testing life cycles', 'Testing principles, levels, and types', 'Test scenarios, test cases, and test data', 'Defect life cycle and bug reporting', 'Functional, regression, and exploratory testing basics', 'Test documentation and sample application exercises'] },
  AutoCAD: { slug: 'autocad', heading: 'Develop Precision Drafting Skills with AutoCAD.', summary: 'Learn AutoCAD in Pune with drawing tools, precision drafting, dimensions, layers, annotations, and CAD exercises.', audience: 'Engineering and architecture students, drafting learners, designers, and professionals who need CAD fundamentals.', topics: ['Interface, workspace, and drawing setup', 'Basic drawing and modify commands', 'Layers, line types, and object properties', 'Dimensions, text, and annotations', 'Blocks, layouts, and plotting fundamentals', 'Practice drawings based on course discipline'] },
  SolidWorks: { slug: 'solidworks', heading: 'Turn Design Ideas into 3D Models with SolidWorks.', summary: 'Learn SolidWorks in Pune with 3D part modelling, sketches, assemblies, drawings, and mechanical-design exercises.', audience: 'Mechanical engineering students, product-design learners, CAD beginners, and professionals working with 3D design.', topics: ['Interface and sketching tools', 'Dimensions, constraints, and design intent', 'Part modelling with features', 'Assembly creation and component relationships', 'Engineering drawings and annotations', 'Guided modelling exercises and design practice'] },
  CATIA: { slug: 'catia', heading: 'Build 3D Design Skills with CATIA.', summary: 'Learn CATIA in Pune with CAD modelling fundamentals, sketch-based features, 3D part design, assemblies, and engineering practice.', audience: 'Engineering students, mechanical-design learners, and professionals interested in CAD and product design.', topics: ['CATIA interface and workbench orientation', 'Sketcher tools and constraints', 'Part design and feature-based modelling', 'Basic assembly concepts where included', 'Technical drawing and documentation fundamentals', 'Guided exercises aligned with course level'] }
};
const courseFaqs = {
  'Python Programming': [
    { question: 'Do I need programming experience to learn Python?', answer: 'Beginners can start with basic computer knowledge and learn programming concepts step by step.' },
    { question: 'Is Python useful for jobs?', answer: 'Python is used in software development, automation, data analysis, and AI-related work. Career outcomes depend on practice, projects, and broader skills.' }
  ],
  'Java Programming': [
    { question: 'Is Java suitable for beginners?', answer: 'Learners can begin with programming basics and gradually progress to object-oriented concepts.' },
    { question: 'Where is Java used?', answer: 'Java is used in enterprise software, backend services, and a range of application-development environments.' }
  ],
  'C Programming': [
    { question: 'Is C a good first programming language?', answer: 'C can be a useful first language because it introduces structured programming and core computing concepts.' },
    { question: 'Do I need prior coding knowledge?', answer: 'Prior coding experience is not required for a beginner-level course; confirm prerequisites for the current batch with the team.' }
  ],
  'C++': [
    { question: 'What is C++ used for?', answer: 'C++ is used in areas such as systems software, performance-sensitive applications, and game development.' },
    { question: 'Is C++ suitable for beginners?', answer: 'Learners can start with programming fundamentals and progress to object-oriented concepts through guided practice.' }
  ],
  SQL: [
    { question: 'What is SQL used for?', answer: 'SQL is used to query and manage data in relational database systems.' },
    { question: 'Is SQL useful for data analytics?', answer: 'Yes. SQL is commonly used to retrieve and prepare data for reporting and analysis.' }
  ],
  'Power BI': [
    { question: 'What is Microsoft Power BI used for?', answer: 'Power BI is used to analyse data and create interactive reports and dashboards.' },
    { question: 'Is Excel knowledge helpful?', answer: 'Familiarity with spreadsheets can make data preparation and reporting concepts easier to understand.' }
  ],
  'Web Development': [
    { question: 'Do I need coding experience to learn web development?', answer: 'Beginners can start with HTML, CSS, and JavaScript fundamentals through guided exercises.' },
    { question: 'Will I build a website?', answer: 'The course topics cover website-building practice. Confirm the exact projects included in the current syllabus.' }
  ],
  'AI & Machine Learning': [
    { question: 'Do I need Python before learning machine learning?', answer: 'Python is widely used in machine learning. A course may cover the required basics or recommend learning them first; confirm the current prerequisites.' },
    { question: 'What is the difference between AI and machine learning?', answer: 'AI is the broader field of building systems that perform tasks associated with intelligence; machine learning is one approach within AI.' }
  ],
  'Data Analysis': [
    { question: 'What does a data analyst do?', answer: 'A data analyst prepares and examines data, identifies patterns, and communicates findings to support decisions.' },
    { question: 'Which tools are covered?', answer: 'The current course description mentions Excel and Python. Confirm the exact tools in the latest syllabus.' }
  ],
  'Software Testing': [
    { question: 'What is software testing?', answer: 'Software testing evaluates software to identify defects and check whether it meets specified requirements.' },
    { question: 'Do I need programming skills for software testing?', answer: 'Manual testing fundamentals can be learned without advanced coding. Automation testing may require programming skills.' }
  ],
  AutoCAD: [
    { question: 'What is AutoCAD used for?', answer: 'AutoCAD is used to create and edit technical drawings in fields such as architecture, engineering, and construction.' },
    { question: 'Do I need drawing experience?', answer: 'Beginners can learn CAD tools from the basics, although familiarity with technical drawings can help.' }
  ],
  SolidWorks: [
    { question: 'What is SolidWorks used for?', answer: 'SolidWorks is used for 3D mechanical design, part modelling, assemblies, and engineering drawings.' },
    { question: 'Do I need AutoCAD before SolidWorks?', answer: 'Not necessarily. Basic engineering-drawing knowledge can help, but beginners can learn SolidWorks directly.' }
  ],
  CATIA: [
    { question: 'What is CATIA used for?', answer: 'CATIA supports product design and engineering workflows across industries such as aerospace, automotive, and manufacturing.' },
    { question: 'Do I need prior CAD experience?', answer: 'Prior CAD experience can help but may not be required for an introductory course. Confirm the current prerequisites with the team.' }
  ]
};

const internships = [
  ['Web Development', 'bi-globe2', 'Build responsive websites and web applications using HTML, CSS, JavaScript, React, and Node.js through guided project work.'],
  ['App Development', 'bi-phone', 'Explore mobile app screens, features, and API integration through a practical project path. Ask the team to confirm the current platform and track details.'],
  ['Data Science', 'bi-bar-chart-line', 'Work with Python datasets, data visualisation, and introductory predictive analysis through guided exercises.'],
  ['AI & Machine Learning', 'bi-robot', 'Explore how machine-learning models are trained, tested, and improved using practical examples and guided project work.'],
  ['Data Analytics', 'bi-graph-up-arrow', 'Turn data into useful insights using spreadsheet, visualisation, and reporting tools confirmed for the current track.'],
];
const internshipFaqs = [
  { question: 'Which internships are available in Pune?', answer: `Current tracks include ${internships.map(item => item[0]).join(', ')}. Contact Jay Dynamic Solutions to confirm the current programme details.` },
  { question: 'Who can apply for an internship?', answer: 'Eligibility and prerequisites depend on the track. Share your education and experience with the team to confirm whether a programme is a good fit.' },
  { question: 'How long does an internship last?', answer: 'Duration, weekly hours, and batch timings vary by track and are shared by the team when you enquire.' },
  { question: 'Is there a programme fee or stipend?', answer: 'Fee and stipend details depend on the programme. The team will confirm the full terms before you decide to enrol.' },
  { question: 'Will I receive an internship certificate?', answer: 'Ask the team whether a completion certificate is offered for the track and what requirements apply.' },
  { question: 'Do I need prior knowledge to join?', answer: 'Prerequisites vary by track. Tell the team what you have studied so far and they can suggest a suitable starting point.' }
];

const serviceDetails = [
  { slug: 'website-design-development', name: 'Website Design & Development', title: 'Website Design & Development in Pune | Jay Dynamic Solutions', description: 'Custom website design and development for Pune businesses and startups. Fast, mobile-friendly websites built around your goals.', heading: 'Website Design & Development in Pune', intro: 'We design and build websites that help businesses in Pune get found, build trust, and turn visitors into enquiries. Whether you need a new company website, a redesign, or a custom web application, we start by understanding your goals, audience, and budget, then recommend the right approach.', icon: 'bi-window-stack', includes: ['Responsive design for phones, tablets, and desktops', 'Fast-loading pages with a search-friendly structure', 'Contact forms and enquiry paths; WhatsApp or map integrations can be scoped to the project', 'Testing across devices and browsers before launch', 'Launch support and post-launch help by agreed scope'] },
  { slug: 'web-applications', name: 'Web Applications', title: 'Web Application Development in Pune | Jay Dynamic Solutions', description: 'Custom web application development in Pune for dashboards, portals, and business tools built around your workflow.', heading: 'Custom Web Application Development in Pune', intro: 'Off-the-shelf software rarely fits every process. We design and develop web applications that match your workflow, from customer portals and booking systems to admin dashboards and management tools. We start by understanding your goals, users, and budget, then recommend a practical scope you can launch and grow.', icon: 'bi-code-slash', includes: ['Business and admin dashboards for sales, operations, and reporting', 'Customer or student portals with logins, forms, and tracking', 'Booking, enquiry, and workflow tools to reduce manual follow-ups', 'Responsive screens designed around your users and data', 'Payment, WhatsApp, email, or existing-system integrations scoped to requirements'] },
  { slug: 'mobile-app-development', name: 'Mobile App Development', title: 'Mobile App Development in Pune | Jay Dynamic Solutions', description: 'Custom Android and cross-platform mobile app development in Pune for startups, businesses, and colleges. Discuss your app idea.', heading: 'Mobile App Development Company in Pune', intro: 'A useful app solves one problem clearly. We help define the problem, plan the features that matter first, and shape a practical path from design through development and launch. Platform availability and project scope are confirmed during discovery.', icon: 'bi-phone', includes: ['Business and service apps for bookings, orders, and customer accounts', 'Focused MVP planning for startup ideas', 'Education and training app concepts', 'Internal team apps for field work, approvals, and reporting', 'Backends and APIs for logins, data, payments, or administration, where needed'] },
  { slug: 'crm-software', name: 'CRM Software', title: 'CRM Software Development in Pune | Jay Dynamic Solutions', description: 'Custom CRM software development in Pune to manage leads, customers, and follow-ups. Built around your workflow.', heading: 'Custom CRM Software Development in Pune', intro: 'Many businesses track enquiries across spreadsheets, notebooks, and chats. A CRM can bring leads, customers, follow-ups, and reports into one system built around your process. We first learn how your team handles enquiries, then scope the workflow and reporting needs.', icon: 'bi-person-lines-fill', includes: ['Lead and enquiry capture from agreed sources', 'Customer and contact records with interaction history', 'Follow-up reminders, tasks, and status tracking', 'Sales pipeline and reports for managers', 'User roles and integrations with email, messaging, payments, or a website, where agreed'] },
  { slug: 'billing-software', name: 'Billing Software', title: 'Billing Software Development in Pune | Jay Dynamic Solutions', description: 'Custom billing and invoicing software development in Pune for shops, businesses, and institutes. Discuss your requirements.', heading: 'Custom Billing Software Development in Pune', intro: 'Manual billing and spreadsheets can take time and lead to mistakes. A custom billing system can organise invoices, payment status, and business records. We learn how you handle products, taxes, discounts, and customers before recommending a practical scope.', icon: 'bi-receipt-cutoff', includes: ['Invoice formats and customer details', 'Product or service catalogues, pricing, and tax-rate requirements', 'Paid, partial, and pending payment tracking', 'Sales, tax summary, and outstanding-payment reports', 'Inventory, invoice sharing, and data export scoped to your process; GST rules confirmed with your advisor'] },
  { slug: 'hrms-software', name: 'HRMS Software', title: 'HRMS Software Development in Pune | Jay Dynamic Solutions', description: 'Custom HRMS software development in Pune for attendance, leave, payroll, and employee records. Built around your policies.', heading: 'Custom HRMS Software Development in Pune', intro: 'Managing attendance in one sheet, leave in another, and salaries in a third can lead to errors and delays. We scope HR systems around employee records, attendance, leave, and approvals. Payroll and statutory requirements are confirmed with your organisation and compliance advisor.', icon: 'bi-people', includes: ['Employee profiles, documents, joining, and exit workflows', 'Attendance and leave requests, balances, and approvals', 'Payroll, payslips, and statutory components only where agreed and reviewed', 'Employee self-service, recruitment, or onboarding workflows as required', 'HR reporting, roles, permissions, and device integrations scoped after review'] },
  { slug: 'custom-business-software', name: 'Custom Business Software', title: 'Custom Software Development in Pune | Jay Dynamic Solutions', description: 'Custom business software development in Pune for CRM, billing, HRMS, and web apps built around your workflow.', heading: 'Custom Business Software Development in Pune', intro: 'When spreadsheets and disconnected tools slow work down, a focused software solution can help. We map your current process, identify priorities, and plan a practical solution that can be delivered in stages.', icon: 'bi-puzzle', includes: ['Workflow and requirements discovery', 'Internal tools, portals, and dashboards', 'CRM, billing, or HRMS project scoping', 'Integration planning for existing systems', 'Phased delivery and support planning'] },
  { slug: 'ui-ux-design', name: 'UI/UX Design', title: 'UI/UX Design Services in Pune | Jay Dynamic Solutions', description: 'UI/UX design services in Pune for websites, web apps, and mobile apps. Clear wireframes and prototypes shaped around user needs.', heading: 'UI/UX Design Services in Pune', intro: 'Good design helps people find information, understand an offer, and complete tasks. We study user needs and project goals, then shape clear, consistent screens that can be reviewed before development.', icon: 'bi-bezier2', includes: ['User needs and project requirements', 'User flows and information structure', 'Wireframes and visual interface design', 'Interactive prototype and review planning', 'Design system and developer handoff scoped to the project'] },
  { slug: 'e-commerce-solutions', name: 'E-commerce Solutions', title: 'E-commerce Development in Pune | Jay Dynamic Solutions', description: 'E-commerce website and online store development in Pune with product catalogues, payments, and order workflows.', heading: 'E-commerce Website Development in Pune', intro: 'Selling online works best when the store is straightforward for customers and practical to manage. We plan e-commerce projects around your products, customers, and goals, then recommend a platform and scope that can grow in stages.', icon: 'bi-cart3', includes: ['Product catalogues with categories, variants, images, and pricing', 'Cart and mobile checkout requirements', 'Payment gateway and order workflow planning, subject to provider approval', 'Inventory and shipping integrations where supported', 'Store administration, offers, customer accounts, and search-friendly structure as needed'] },
  { slug: 'maintenance-support', name: 'Maintenance & Support', title: 'Website & Software Maintenance in Pune | Jay Dynamic Solutions', description: 'Reliable website, app, and software maintenance in Pune: updates, security, backups, and fixes. Discuss a support plan.', heading: 'Website and Software Maintenance and Support in Pune', intro: 'Launching is only the start. Websites and software need updates, backups, security checks, and fixes to stay reliable. We review your system, hosting, and current issues, then agree on a support scope, response expectations, and reporting.', icon: 'bi-shield-check', includes: ['Software and security update planning', 'Backup and recovery requirements', 'Performance, uptime, and error review', 'Bug fixes and minor content changes by agreed scope', 'Support request handling and periodic reporting as agreed'] },
];
const serviceFaqs = {
  'website-design-development': [
    { question: 'How much does a website cost in Pune?', answer: 'Cost depends on the number of pages, features, and design complexity. Share your requirements and we can prepare a project-specific quote.' },
    { question: 'How long does it take to build a website?', answer: 'The timeline depends on the page count, functionality, content, and review process. We confirm milestones in the project plan.' },
    { question: 'Can you redesign my existing website?', answer: 'Yes. We can discuss a redesign, review the current structure and content, and plan improvements while accounting for existing search visibility.' },
    { question: 'Will my website work on mobile and rank on Google?', answer: 'We can plan responsive layouts and search-friendly structure. Search rankings depend on many factors, so no specific position can be guaranteed.' },
    { question: 'Do you provide support after launch?', answer: 'Post-launch support can be discussed and included in the agreed project scope.' }
  ],
  'web-applications': [
    { question: 'What is a custom web application?', answer: 'It is software that runs in a browser and is designed around specific processes, such as a dashboard, portal, or management tool.' },
    { question: 'How much does web application development cost in Pune?', answer: 'Cost depends on features, users, integrations, and design requirements. Share your needs for a project-specific quote.' },
    { question: 'How long does it take to build a web application?', answer: 'The timeline depends on scope, integrations, and review cycles. We confirm a schedule after requirements are understood.' },
    { question: 'Can you add features or integrations to an existing system?', answer: 'We can review the existing system and requirements, then confirm whether the requested extension or integration is practical.' },
    { question: 'Will my team get training and support after launch?', answer: 'Training and ongoing support can be scoped as part of the project plan.' }
  ],
  'mobile-app-development': [
    { question: 'What does a mobile app development company do?', answer: 'A mobile app project can include defining goals, planning features, designing screens, development, testing, and launch planning. We agree on the scope with you first.' },
    { question: 'Should I build an Android app, an iOS app, or both?', answer: 'The right choice depends on your audience, budget, and goals. We can discuss Android-only, iOS-only, and cross-platform approaches during discovery.' },
    { question: 'What is the difference between native and cross-platform apps?', answer: 'Native apps are built for an individual platform. Cross-platform approaches use a shared codebase for multiple platforms. We can review the trade-offs against your project needs.' },
    { question: 'Can you build an MVP for a startup idea?', answer: 'We can help scope a focused first version around the essential features you want to evaluate. The proposed features and platform are confirmed before work begins.' },
    { question: 'How much does a mobile app cost?', answer: 'Cost depends on features, platforms, design, backend needs, and integrations. Share your idea for a tailored estimate.' }
  ],
  'crm-software': [
    { question: 'What is CRM software and why might a business need it?', answer: 'CRM software keeps leads, customers, and follow-up activity organised in one system. A tailored workflow can help a team keep track of enquiries and their status.' },
    { question: 'How much does custom CRM development cost?', answer: 'Cost depends on modules, users, reports, and integrations. We discuss the workflow and provide a scope-specific estimate.' },
    { question: 'Should I choose a custom CRM or a ready-made CRM?', answer: 'Ready-made tools can suit standard processes. Custom development may fit specific workflows or reports. We can compare the options with you before recommending a scope.' },
    { question: 'Can a CRM be tailored for a college or training centre?', answer: 'Share the admissions and follow-up workflow you need to support. We can review the requirements and confirm the proposed scope.' },
    { question: 'Will my team find the CRM easy to use?', answer: 'We can shape the screens and workflow around your team’s steps and review them with you as part of the project.' }
  ],
  'billing-software': [
    { question: 'What is custom billing software?', answer: 'Custom billing software is planned around a business’s products, invoice format, payment workflow, and reporting requirements.' },
    { question: 'Can you build GST billing software in Pune?', answer: 'GST calculations and compliance requirements can be discussed as project requirements. We confirm the current scope with you, and recommend review by your accountant or compliance advisor.' },
    { question: 'How much does custom billing software cost?', answer: 'Cost depends on features, users, reports, integrations, inventory needs, and the complexity of your pricing and tax rules.' },
    { question: 'Can the software handle inventory with billing?', answer: 'Inventory and stock workflows can be considered as part of the requirements and scoped to the way you track products.' },
    { question: 'Can I share invoices by WhatsApp or email?', answer: 'Invoice generation and sharing options can be reviewed during discovery and depend on the chosen platform and its current APIs.' }
  ],
  'hrms-software': [
    { question: 'What is HRMS software?', answer: 'A Human Resource Management System organises employee information and HR workflows such as attendance, leave, onboarding, and reporting.' },
    { question: 'How much does custom HRMS development cost?', answer: 'Cost depends on the modules, employee count, payroll and leave rules, attendance setup, and integrations required.' },
    { question: 'Should I choose a custom HRMS or a ready-made HR tool?', answer: 'Ready-made tools can suit standard needs. Custom development may be useful for specific approval, shift, or reporting rules. We can compare both approaches.' },
    { question: 'Can the HRMS handle payroll, PF, ESI, or professional tax?', answer: 'These features and statutory rules must be confirmed for your organisation and reviewed with your accountant or compliance advisor before implementation.' },
    { question: 'Can you integrate biometric or mobile attendance?', answer: 'Tell us the device or attendance workflow you use. We can check the available integration options and confirm what can be included.' }
  ],
  'custom-business-software': [
    { question: 'What is custom software development?', answer: 'It is the design and development of software around a business’s workflows, rules, reports, and users rather than a generic process.' },
    { question: 'How much does custom business software cost?', answer: 'Cost depends on features, users, integrations, design requirements, and the platforms involved. We prepare an estimate after discussing the requirements.' },
    { question: 'Should I choose custom software or a ready-made product?', answer: 'A ready-made product can be a good fit when it meets most needs. Custom software may suit specific workflows, reports, or integrations. We can compare both options.' },
    { question: 'What types of business software can you build?', answer: 'The current service list includes CRM, billing, HRMS, web applications, dashboards, portals, mobile apps, and workflow tools. Final scope depends on your requirements.' },
    { question: 'Can you build software for a startup with a limited budget?', answer: 'We can discuss a phased scope that starts with the essential workflow and leaves additional features for later stages.' }
  ],
  'ui-ux-design': [
    { question: 'What is UI/UX design and why does it matter?', answer: 'UX focuses on how a product works and the steps people take. UI focuses on its visual interface. Both help make websites and apps clear to use.' },
    { question: 'How much does UI/UX design cost?', answer: 'Cost depends on the number of screens, product complexity, research, prototyping, and design system requirements.' },
    { question: 'What is the difference between wireframes and prototypes?', answer: 'Wireframes show page or screen structure. Prototypes let people click through a proposed flow before development.' },
    { question: 'Do you provide design files in Figma?', answer: 'Tell us your preferred design tool and handoff format. We will confirm the deliverables in the project scope.' },
    { question: 'Can you redesign an existing website or app?', answer: 'Yes. We can review what is working and what needs improvement, while considering existing content and search visibility.' }
  ],
  'e-commerce-solutions': [
    { question: 'How much does it cost to build an e-commerce website?', answer: 'Cost depends on the product catalogue, platform, design, payment and shipping integrations, and any custom features.' },
    { question: 'Should I use Shopify, WooCommerce, or a custom store?', answer: 'Hosted platforms can be quicker to start, while other approaches allow different levels of control. We can review your products, budget, and growth plans to discuss fit.' },
    { question: 'Which payment gateways can you integrate?', answer: 'Payment options depend on the selected provider, approval, and integration support. We confirm feasibility during project planning.' },
    { question: 'Can the store handle shipping and delivery?', answer: 'Shipping rules and courier integrations can be assessed based on the providers you use and their available integrations.' },
    { question: 'Can I manage products and orders myself?', answer: 'Product and order administration requirements can be included in the store scope. We confirm the tools and training needed during planning.' }
  ],
  'maintenance-support': [
    { question: 'What is website and software maintenance?', answer: 'Maintenance is ongoing work to keep software updated and reliable. Depending on the agreed scope, it can include updates, backups, performance reviews, and fixes.' },
    { question: 'How much does website maintenance cost?', answer: 'Cost depends on system complexity, update frequency, support needs, and response expectations.' },
    { question: 'What is an annual maintenance contract?', answer: 'An annual maintenance contract defines support services, fees, and response expectations for a year. The exact inclusions should be agreed in writing.' },
    { question: 'Can you maintain a website built by another company?', answer: 'We first need to review the code, hosting, access, and current issues to confirm whether support is practical and what preparation is needed.' },
    { question: 'How quickly do you respond to support requests?', answer: 'Response expectations depend on the agreed support plan and issue severity. They should be set out in the plan before work begins.' },
    { question: 'Can you guarantee a website will never be hacked?', answer: 'No provider can guarantee that. Regular updates, secure access, monitoring, and backups can reduce risk and support recovery.' }
  ]
};
const serviceProcessSteps = {
  'website-design-development': [['Discovery', 'We learn your goals, audience, content, and requirements.'], ['Design', 'We prepare page layouts and visual direction for review.'], ['Development', 'We build the agreed pages and test them across devices.'], ['Launch and support', 'We plan launch and any post-launch support in the agreed scope.']],
  'web-applications': [['Requirements', 'We map your users, processes, data, and priorities.'], ['Design and prototype', 'We shape screens and workflows for your review.'], ['Development and testing', 'We build and test the agreed features across devices.'], ['Launch and support', 'We plan deployment, onboarding, and post-launch improvements.']],
  'mobile-app-development': [['Idea and scope', 'We identify goals, users, and must-have features.'], ['UI/UX design', 'We plan screens and flows for your review.'], ['Development and integration', 'We build the agreed app and connect required services.'], ['Testing and launch', 'We plan device testing, release, and support needs.']],
  'crm-software': [['Discovery', 'We map leads, stages, team roles, and reporting needs.'], ['Design', 'We shape screens and workflow for your approval.'], ['Development and testing', 'We check the agreed system with real-use scenarios.'], ['Launch and training', 'We plan data preparation, team onboarding, and go-live.']],
  'billing-software': [['Discovery', 'We review invoices, products, tax requirements, and reports.'], ['Design', 'We plan invoice formats and screens for your review.'], ['Development and testing', 'We test the agreed workflow using sample transactions.'], ['Launch and support', 'We plan data preparation, team onboarding, and future changes.']],
  'hrms-software': [['Discovery', 'We map HR policies, roles, approvals, and reports.'], ['Design', 'We shape screens and workflows for your review.'], ['Development and testing', 'We test the agreed workflows against sample scenarios.'], ['Launch and support', 'We plan data preparation, team onboarding, and future updates.']],
  'custom-business-software': [['Discovery', 'We clarify goals, users, current processes, and priorities.'], ['Planning and design', 'We agree on scope, screens, and workflows.'], ['Development and testing', 'We build in stages with regular reviews.'], ['Launch and growth', 'We plan onboarding, support, and future improvements.']],
  'ui-ux-design': [['Discovery', 'We discuss goals, users, constraints, and context.'], ['Structure', 'We map user flows and prepare wireframes for feedback.'], ['Visual design', 'We develop screens and components around your brand.'], ['Prototype and handoff', 'We review the proposed experience and agree on handoff materials.']],
  'e-commerce-solutions': [['Discovery', 'We review products, customers, payments, shipping, and goals.'], ['Design', 'We plan the store layout and checkout flow.'], ['Development and testing', 'We test the agreed catalogue, checkout, and order flows.'], ['Launch and support', 'We plan product setup, team onboarding, and growth support.']],
  'maintenance-support': [['Review', 'We assess your site or software, hosting, and current issues.'], ['Plan', 'We agree on scope, response expectations, and reporting.'], ['Onboarding', 'We organise access and agree on backups and an initial review.'], ['Ongoing care', 'We carry out the agreed updates, reviews, fixes, and reporting.']]
};
const serviceConsiderations = {
  'mobile-app-development': { title: 'Android, iOS, or cross-platform?', body: 'Not every project needs two separate apps. We compare platform approaches against your users, budget, timeline, and required device features, then confirm the proposed platform before development.' },
  'crm-software': { title: 'Custom CRM or ready-made CRM?', body: 'Ready-made tools can be a good start for standard needs. A custom CRM may fit when your process, reports, or integrations are specific. We can compare both options with you.' },
  'billing-software': { title: 'Custom billing or ready-made software?', body: 'Ready-made tools work well for many standard workflows. A custom system may fit specific pricing rules, reports, or integrations. We can help compare scope and cost before a decision.' },
  'hrms-software': { title: 'Custom HRMS or a ready-made HR tool?', body: 'Ready-made tools can suit standard requirements. A custom HRMS may fit specific leave, shift, approval, or reporting rules. We can compare approaches while confirming statutory requirements with your advisor.' },
  'custom-business-software': { title: 'Custom software or an existing product?', body: 'An existing tool may be the best fit when it already covers your needs. Custom development is worth considering when the workflow, reports, or integrations are specific. We’ll discuss both options openly.' },
  'ui-ux-design': { title: 'UI and UX work together', body: 'UX is the structure, steps, and ease of use. UI is the visual layer, including layout, colours, and typography. A product needs both a clear flow and a consistent interface.' },
  'e-commerce-solutions': { title: 'Hosted platform or custom store?', body: 'Hosted platforms can be quick to launch and suit many small stores. A custom build may suit specific pricing, workflows, or integrations. We can review your catalogue, budget, and growth plans before recommending an approach.' },
  'maintenance-support': { title: 'Support scope and response expectations', body: 'Maintenance can be planned around your system, update frequency, and support needs. The plan should state what is included, how to request help, and the response expectations.' }
};
const serviceContexts = {
  'website-design-development': 'A clear website gives visitors a useful way to understand your offer, build trust, and make an enquiry. We keep the structure and next steps focused on your business goals.',
  'web-applications': 'A custom web application can bring a workflow, data, and user actions into one browser-based system. The right first version depends on the people who will use it and the process it supports.',
  'mobile-app-development': 'A strong app begins with a clearly defined user need. Planning the essential features first helps keep the initial scope practical and easier to review.',
  'crm-software': 'A CRM can give a team one view of leads, customer conversations, and follow-ups. The workflow should match how enquiries move through your organisation.',
  'billing-software': 'A billing workflow is shaped by products, taxes, discounts, customers, and reporting. These details should be agreed before choosing features or invoice formats.',
  'hrms-software': 'Different organisations have different shifts, leave policies, approval paths, and employee needs. An HRMS should reflect those requirements and be reviewed for compliance.',
  'custom-business-software': 'Software is most useful when it improves a real workflow. We first identify where repeated entry, disconnected tools, or manual steps are slowing work down.',
  'ui-ux-design': 'Design is more than appearance. A clear interface helps people understand what to do, move through a product, and complete tasks with less confusion.',
  'e-commerce-solutions': 'A good online store needs a clear customer journey and manageable operations, from product discovery through checkout and order handling.',
  'maintenance-support': 'Regular maintenance helps keep digital systems updated and reliable after launch. The right scope depends on the technology, access, and support needs.'
};

const pageData = { courses, internships };
const blogStore = require('./blogStore');
const blogPosts = [
  { slug: 'technology-with-purpose-growth-with-impact', title: 'Technology with Purpose. Growth with Impact.', description: 'How practical digital solutions can help businesses innovate, work efficiently, and grow online.', body: 'At Jay Dynamic Solutions, we transform ideas into practical digital solutions that help businesses innovate, operate efficiently, and grow online. From website development and custom software development to digital marketing, SEO, and IT training, we deliver technology-focused solutions tailored to your goals.' },
  { slug: 'your-vision-engineered-into-reality', title: 'Your Vision, Engineered into Reality.', description: 'A practical approach to turning ideas into digital products and useful technology solutions.', body: 'Jay Dynamic Solutions transforms ideas into digital experiences through website development, custom software, mobile applications, and technology solutions designed to support business growth and digital progress.' }
];

async function getBlogPosts() {
  const localPosts = await blogStore.read();
  let databasePosts = [];
  if (SiteSetting.db.readyState === 1) {
    const settings = await SiteSetting.findOne({ key: 'main' }).select('blogPosts').lean();
    databasePosts = (settings?.blogPosts || []).filter(post => post.isActive !== false);
  }
  const postsBySlug = new Map([...databasePosts, ...localPosts, ...blogPosts].map(post => [post.slug, post]));
  return [...postsBySlug.values()].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

const SiteSetting = require('../models/SiteSetting');

const seoPageOptions = [
  { key: 'home', path: '/', label: 'Home' },
  { key: 'services', path: '/services', label: 'Services' },
  { key: 'career_acceleration', path: '/career-acceleration', label: 'Career page' },
  { key: 'about', path: '/about', label: 'About' },
  { key: 'contact', path: '/contact', label: 'Contact' },
  { key: 'blog', path: '/blog', label: 'Blog' },
  ...serviceDetails.map(service => ({ key: `service_${service.slug.replace(/-/g, '_')}`, path: `/services/${service.slug}`, label: `Service: ${service.name}` })),
  ...blogPosts.map(post => ({ key: `blog_${post.slug.replace(/-/g, '_')}`, path: `/blog/${post.slug}`, label: `Blog: ${post.title}` })),
];
const seoPageKeys = new Map(seoPageOptions.map(page => [page.path, page.key]));
const getSeoKeywords = (settings, path) => {
  const key = seoPageKeys.get(path);
  const values = settings?.seoKeywords?.[key];
  return Array.isArray(values) ? values : [];
};
exports.seoPageOptions = seoPageOptions;
exports.getSeoKeywords = getSeoKeywords;

const getSiteSettings = async () => {
  // Public pages can render with the schema defaults while MongoDB is offline.
  // The persisted setting will be picked up again once the connection returns.
  if (SiteSetting.db.readyState !== 1) return { key: 'main', satEnabled: true, collegeTrainingEnabled: true, coursesEnabled: true };
  const settings = await SiteSetting.findOneAndUpdate(
    { key: 'main' },
    { $setOnInsert: { key: 'main', satEnabled: true, collegeTrainingEnabled: true, coursesEnabled: true } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return settings;
};

exports.home = async (req, res, next) => {
  try {
    const settings = await getSiteSettings();
    res.render('home', {
      title: 'IT Services in Pune | Website & Software Development',
      description: 'IT services in Pune for small businesses: website, web app, mobile app, CRM, and custom software development. Based in Wagholi.',
      canonical: 'https://www.jdsolutionss.com/',
      seoKeywords: getSeoKeywords(settings, req.path),
      ...pageData,
      faqItems: [
        { question: 'What IT services does Jay Dynamic Solutions provide in Pune?', answer: 'Jay Dynamic Solutions provides website development, custom software development, web and mobile applications, CRM and business software solutions, UI/UX design, and technical support for businesses and startups in Pune.' },
        { question: 'How can website development help my business grow?', answer: 'A professional website helps a business build credibility, showcase its services, reach potential customers online, and generate enquiries. Jay Dynamic Solutions develops responsive websites around business goals and audiences.' },
        { question: 'Do you provide custom software development in Pune?', answer: 'Yes. Jay Dynamic Solutions develops custom software and business applications based on project requirements, including dashboards, customer management systems, billing solutions, automation tools, and web applications.' },
        { question: 'How much does website development cost in Pune?', answer: 'Website development costs depend on the number of pages, design requirements, features, integrations, and project complexity. Contact Jay Dynamic Solutions for a quotation tailored to your requirements.' },
        { question: 'What industries can benefit from IT services?', answer: 'Businesses in manufacturing, education, healthcare, retail, software, and startups can use digital solutions to improve productivity, streamline operations, and strengthen their online presence.' }
      ],
      homePage: true,
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      message: req.query.message
    });
  } catch (error) { next(error); }
};
exports.courses = async (req, res, next) => {
  try {
    const settings = await getSiteSettings();
    if (settings.coursesEnabled === false) return res.status(404).render('error', { message: 'This page is currently unavailable.' });
    res.render('courses', {
      title: 'IT & Engineering Courses in Pune | Programming, Data & CAD',
      description: 'Explore IT and engineering courses in Pune, including Python, Java, web development, AI and machine learning, data analytics, AutoCAD, SolidWorks, and CATIA.',
      canonical: `https://www.jdsolutionss.com${req.path}`,
      courses: courseCatalog.map(course => ({ ...course, slug: courseDetails[course.name].slug })),
      courseNames: courses,
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      message: req.query.message
    });
  } catch (error) { next(error); }
};
exports.courseDetail = async (req, res, next) => {
  try {
    const course = courseCatalog.find(item => courseDetails[item.name]?.slug === req.params.courseSlug);
    if (!course) return res.status(404).render('error', { message: 'The course page you requested could not be found.', noindex: true });
    const settings = await getSiteSettings();
    if (settings.coursesEnabled === false) return res.status(404).render('error', { message: 'This page is currently unavailable.', noindex: true });
    const detail = courseDetails[course.name];
    const faqItems = [
      ...courseFaqs[course.name],
      { question: `Who is the ${course.name} course for?`, answer: detail.audience },
      { question: 'Will I work on practical exercises or projects?', answer: 'Practical work depends on the current course format. Ask the team to confirm the exercises and projects included in the latest syllabus.' },
      { question: 'How do I confirm the syllabus and schedule?', answer: 'Send an enquiry and the team can share current course details, prerequisites, schedule, format, and fees.' }
    ];
    const relatedCourses = courseCatalog.filter(item => item.category === course.category && item.name !== course.name)
      .slice(0, 3).map(item => ({ ...item, slug: courseDetails[item.name].slug }));
    res.render('course-detail', {
      ...course,
      ...detail,
      title: `${course.name} Course in Pune | Jay Dynamic Solutions`,
      description: `${detail.summary} Explore the ${course.name} course in Pune with Jay Dynamic Solutions. Enquire for current course details.`,
      courseDescription: course.description,
      canonical: `https://www.jdsolutionss.com/courses/${detail.slug}`,
      faqItems,
      relatedCourses,
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      message: req.query.message
    });
  } catch (error) { next(error); }
};
exports.careerAcceleration = async (req, res, next) => {
  try {
    const settings = await getSiteSettings();
    res.render('career-acceleration', {
      title: 'Careers at Jay Dynamic Solutions | Open Roles in Pune',
      description: 'Explore current career opportunities at Jay Dynamic Solutions in Pune and contact our hiring team about an open role.',
      canonical: `https://www.jdsolutionss.com${req.path}`,
      seoKeywords: getSeoKeywords(settings, req.path),
      careerJobs: (settings.careerJobs || []).filter(job => job.isActive !== false),
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      message: req.query.message
    });
  } catch (error) { next(error); }
};
exports.internshipsPage = async (req, res, next) => {
  try {
    const settings = await getSiteSettings();
    res.render('internships', {
      title: 'Internships in Pune for Students & Freshers | IT Projects',
      description: 'Explore IT internships in Pune for students and freshers in web development, app development, data science, AI, machine learning, and data analytics. Gain guided project experience in Wagholi.',
      canonical: `https://www.jdsolutionss.com${req.path}`,
      faqItems: internshipFaqs,
      internships,
      internshipNames: internships.map(item => item[0]),
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      message: req.query.message
    });
  } catch (error) { next(error); }
};
const sitePages = {
  services: {
    title: 'IT Services & Website Design',
    seoTitle: 'IT Services in Pune | Software & App Development',
    description: 'IT services in Pune for small businesses: website development, custom web development, mobile apps, CRM, and business software.',
    eyebrow: 'IT SERVICES',
    heading: 'Innovative IT Services in Pune',
    intro: 'Looking for IT services in Pune? Build a business website, web application, mobile app, or custom system with our Wagholi-based team. We also develop CRM, billing, HRMS, and e-commerce software and provide website maintenance and technical support.',
    icon: 'bi-window-stack',
    featuredProjects: [
      {
        name: 'Agricultural Marketplace',
        category: 'FARMER MARKETPLACE',
        description: 'A full-stack marketplace connecting farmers and buyers through a responsive interface in English and Marathi.',
        features: ['JWT + SMS OTP login', 'Admin user management', 'Mandi prices and weather alerts'],
        icon: 'bi-flower1',
        images: ['/Services/F1.jpeg', '/Services/F2.jpeg', '/Services/F3.jpeg', '/Services/F4.jpeg'],
      },
      {
        name: 'Orgenik Farm-to-Home Store',
        category: 'FARM-TO-HOME E-COMMERCE',
        description: 'An e-commerce storefront for Maharashtra-grown native grains, heirloom rice, pulses, spices, and pantry staples, with a direct-from-farm focus.',
        features: ['Searchable pantry catalogue', 'Shopping cart and delivery location', 'Regional produce from Maharashtra'],
        icon: 'bi-basket2',
        images: ['/Services/O1.jpeg', '/Services/O2.jpeg', '/Services/O3.jpeg', '/Services/O4.jpeg'],
      },
    ],
    items: [
      ['Website Design & Development', 'Responsive business websites, landing pages, portfolios, and CMS solutions designed around your goals.', 'bi-window-stack'],
      ['Web Applications', 'Custom dashboards, portals, booking systems, and internal tools that remove friction from everyday work.', 'bi-code-slash'],
      ['Mobile App Development', 'Reliable Android and cross-platform applications with thoughtful user experiences and maintainable code.', 'bi-phone'],
      ['CRM Software', 'Customer relationship tools to manage leads, sales pipelines, follow-ups, and customer support in one place.', 'bi-person-lines-fill'],
      ['Billing Software', 'Billing and invoicing systems with payment tracking, tax-ready records, and clear business reports.', 'bi-receipt-cutoff'],
      ['HRMS Software', 'Human resource systems for employee records, attendance, leave, onboarding, and day-to-day HR workflows.', 'bi-people'],
      ['Custom Business Software', 'Purpose-built software shaped around your customers, team workflows, and specific business needs.', 'bi-puzzle'],
      ['UI/UX Design', 'Research-led interfaces, wireframes, prototypes, and design systems that make products easier to use.', 'bi-bezier2'],
      ['E-commerce Solutions', 'Conversion-focused online stores with secure payments, catalog management, and simple administration.', 'bi-cart3'],
      ['Maintenance & Support', 'Ongoing improvements, security updates, performance checks, and technical support after launch.', 'bi-shield-check'],
    ],
    formTitle: 'Tell us what you want to build',
    formType: 'IT Services',
  },
  'corporate-training': {
    title: 'Corporate Training Programs',
    seoTitle: 'Corporate IT Training in Pune for Teams | Technical Courses',
    description: 'Corporate IT training in Pune for teams and colleges, including Python, Java, web development, software testing, data analytics, Power BI, and AI. Discuss a tailored program.',
    eyebrow: 'CORPORATE TRAINING',
    heading: 'Corporate IT Training for Teams in Pune',
    intro: 'Arrange corporate IT training in Pune for your employees, technical team, or new joiners. Choose practical sessions in programming, web development, software testing, data analytics, Power BI, or AI, shaped around your team’s goals.',
    icon: 'bi-people',
    items: [
      ['Programming & Automation', 'Python, Java, and C++ for developers, engineers, and teams that want to automate repetitive work.', 'bi-code-slash'],
      ['Data & Analytics', 'SQL, Excel, Power BI, and data analysis for teams that work with business data and reporting.', 'bi-bar-chart-line'],
      ['AI & Machine Learning', 'Practical introductions to AI, machine learning, and AI-assisted ways of working.', 'bi-robot'],
      ['Web & Software Development', 'HTML, CSS, JavaScript, and modern web development for in-house teams and new joiners.', 'bi-globe2'],
      ['Software Testing & Quality', 'Manual testing, test-case design, and QA workflows for testing and product teams.', 'bi-check2-square'],
      ['Engineering Design Software', 'AutoCAD, SolidWorks, and CATIA learning paths for engineering and design teams.', 'bi-rulers'],
      ['Custom Training Programs', 'Tell us your tools and goals and we can discuss a programme shaped around your team.', 'bi-sliders'],
    ],
    trainingSteps: [
      ['Discovery call', 'We learn about your team’s roles, current skills, tools, and goals.'],
      ['Custom proposal', 'You receive a plan for topics, schedule, format, and cost.'],
      ['Hands-on delivery', 'Sessions use practical exercises and real scenarios.'],
      ['Assessment and follow-up', 'We review progress and discuss follow-up support.']
    ],
    trainingFormats: ['On-site training at your office in Pune', 'Online live sessions for remote or multi-location teams', 'Weekend, evening, or intensive schedules by agreement'],
    trainingAudiences: ['Teams upskilling current staff', 'Fresher and graduate onboarding batches', 'IT, analytics, engineering, and design teams', 'Colleges and institutes planning student workshops'],
    trainingReasons: ['Customised topics and examples shaped around your team', 'Hands-on practice in each session', 'Clear proposals, schedules, and points of contact', 'Local Pune delivery planning and online options'],
    faqItems: [
      { question: 'What is corporate IT training?', answer: 'It is structured learning for an organisation’s employees, focused on technical skills and tools used at work. We discuss your team’s roles, current level, and goals before shaping a programme.' },
      { question: 'Which topics can you train our team on?', answer: 'Topics include Python, Java, C++, SQL, Excel, Power BI, AI and machine learning, web development, software testing, and engineering design software such as AutoCAD, SolidWorks, and CATIA.' },
      { question: 'Can training be customised for our company?', answer: 'Yes. We can discuss topics, depth, examples, and exercises around your team’s work and skill level.' },
      { question: 'Do you deliver training at our office in Pune?', answer: 'On-site delivery in Pune and online live sessions can be discussed. The agreed format, schedule, and facilities are set out in the proposal.' },
      { question: 'How long is a training programme?', answer: 'Duration depends on the topic, participants’ starting level, and your goals. We confirm a schedule after the discovery conversation.' },
      { question: 'How much does corporate training cost?', answer: 'Cost depends on topic, duration, participant count, location, and customisation. We prepare a proposal with the agreed cost before delivery.' }
    ],
    formTitle: 'Plan a corporate training program',
    formType: 'Corporate Training',
  },
  'college-training': {
    title: 'College Workshops & Student Training',
    seoTitle: 'College Workshops & Student IT Training in Pune',
    description: 'Plan college workshops in Pune for engineering and IT students: programming, web development, data science, AI, IoT, robotics, project labs, and faculty development.',
    eyebrow: 'COLLEGE TRAINING',
    heading: 'College workshops and student training in Pune.',
    intro: 'Bring hands-on IT training to your college in Pune with technical workshops, student project labs, industry seminars, and faculty development. Programs can cover programming, web development, data science, AI, IoT, and robotics.',
    icon: 'bi-mortarboard',
    items: [
      ['Technical Workshops', 'Interactive sessions in web development, programming, data science, AI, IoT, robotics, and cybersecurity.', 'bi-code-square'],
      ['Career & Industry Seminars', 'Help students understand current roles, hiring expectations, portfolios, and the path from campus to career.', 'bi-mic'],
      ['Hands-on Project Labs', 'Students learn by building guided projects with tools, mentorship, reviews, and a clear final outcome.', 'bi-kanban'],
      ['Faculty Development', 'Enable faculty members with updated technology knowledge, teaching resources, and industry context.', 'bi-easel2'],
      ['Summer Training', 'Structured short-term programs for students across engineering, computer applications, and management streams.', 'bi-calendar2-week'],
      ['Campus Engagement', 'Flexible workshops and events planned around your academic calendar, audience, and learning objectives.', 'bi-building'],
    ],
    formTitle: 'Organize a college workshop',
    formType: 'College Workshop',
  },
  about: {
    title: 'About Us',
    seoTitle: 'About Jay Dynamic Solutions | IT Company in Pune',
    description: 'Meet Jay Dynamic Solutions, an IT services company based in Wagholi, Pune, providing website and software development.',
    eyebrow: 'ABOUT JAY DYNAMIC SOLUTIONS',
    heading: 'About Jay Dynamic Solutions: IT Services in Pune',
    intro: 'Jay Dynamic Solutions is an IT company in Wagholi, Pune, helping local businesses with website and software development and practical technology solutions.',
    icon: 'bi-stars',
    items: [
      ['Our approach', 'We listen first, simplify the problem, and deliver work that is useful in the real world.', 'bi-lightbulb'],
      ['Practical delivery', 'We focus on useful outcomes, clear communication, and solutions that fit real workflows.', 'bi-hammer'],
      ['People before process', 'Every program and product is shaped around the people who will use it, learn from it, or depend on it.', 'bi-heart'],
    ],
    formTitle: 'Start a conversation with our team',
    formType: 'General Enquiry',
  },
  contact: {
    title: 'Contact Us',
    seoTitle: 'Contact Jay Dynamic Solutions | IT Services in Pune',
    description: 'Contact our Wagholi, Pune team about website development, custom software, and mobile apps. Call or send an enquiry.',
    eyebrow: 'CONTACT US',
    heading: 'Contact Jay Dynamic Solutions in Pune.',
    intro: 'Get in touch with our Wagholi, Pune team about website or software development and other IT services. Call, WhatsApp, or send an enquiry.',
    icon: 'bi-chat-square-dots',
    items: [
      ['Call us', '+91 83080 35049', 'bi-telephone'],
      ['Email us', 'Info@jdsolutionss.com', 'bi-envelope'],
      ['Visit us', 'Rainbow Crossroad, Wagholi, Pune', 'bi-geo-alt'],
    ],
    formTitle: 'Send us your enquiry',
    formType: 'Contact',
  },
};

exports.page = (slug) => async (req, res, next) => {
  const page = sitePages[slug];
  try {
    const settings = await getSiteSettings();
    if (slug === 'college-training' && settings.collegeTrainingEnabled === false) {
      return res.status(404).render('error', { message: 'This page is currently unavailable.' });
    }
    res.render('page', {
      ...page,
      faqItems: page.faqItems || [],
      slug,
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      title: page.seoTitle,
      canonical: `https://www.jdsolutionss.com/${slug}`,
      seoKeywords: getSeoKeywords(settings, req.path),
      message: req.query.message
    });
  } catch (error) { next(error); }
};
exports.serviceDetail = async (req, res, next) => {
  try {
    const service = serviceDetails.find(item => item.slug === req.params.serviceSlug);
    if (!service) return res.status(404).render('error', { message: 'The service page you requested could not be found.', noindex: true });
    const settings = await getSiteSettings();
    const faqItems = serviceFaqs[service.slug];
    const relatedServices = service.slug === 'custom-business-software'
      ? serviceDetails.filter(item => ['crm-software', 'billing-software', 'hrms-software', 'web-applications', 'mobile-app-development'].includes(item.slug))
        .map(item => ({ slug: item.slug, name: item.name, icon: item.icon }))
      : [];
    res.render('service-detail', {
      ...service,
      faqItems,
      context: serviceContexts[service.slug],
      processSteps: serviceProcessSteps[service.slug],
      consideration: serviceConsiderations[service.slug] || null,
      relatedServices,
      canonical: `https://www.jdsolutionss.com/services/${service.slug}`,
      seoKeywords: getSeoKeywords(settings, req.path),
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      message: req.query.message
    });
  } catch (error) { next(error); }
};
exports.blogIndex = async (req, res, next) => {
  try {
    const settings = await getSiteSettings();
    const posts = await getBlogPosts();
    res.render('blog', {
      title: 'Technology, Learning & Growth | Jay Dynamic Solutions Blog',
      description: 'Ideas on practical technology, website development, software, IT training, and career growth from Jay Dynamic Solutions in Pune.',
      canonical: 'https://www.jdsolutionss.com/blog',
      seoKeywords: getSeoKeywords(settings, req.path),
      posts,
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false
    });
  } catch (error) { next(error); }
};
exports.blogPost = async (req, res, next) => {
  try {
    const posts = await getBlogPosts();
    const post = posts.find(item => item.slug === req.params.postSlug);
    if (!post) return res.status(404).render('error', { message: 'The article you requested could not be found.', noindex: true });
    const settings = await getSiteSettings();
    res.render('blog-post', {
      ...post,
      title: `${post.title} | Jay Dynamic Solutions Blog`,
      canonical: `https://www.jdsolutionss.com/blog/${post.slug}`,
      seoKeywords: getSeoKeywords(settings, req.path),
      posts: posts.filter(item => item.slug !== post.slug),
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false
    });
  } catch (error) { next(error); }
};
exports.sitemap = async (req, res, next) => {
  try {
    const settings = await getSiteSettings();
    const urls = [
      '/', '/services', ...serviceDetails.map(service => `/services/${service.slug}`), '/blog', ...blogPosts.map(post => `/blog/${post.slug}`),
      '/career-acceleration', '/about', '/contact',
    ];
    const entries = urls.map((url) => `  <url><loc>https://www.jdsolutionss.com${url}</loc></url>`).join('\n');
    res.type('application/xml').set('Cache-Control', 'public, max-age=300').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>`
    );
  } catch (error) { next(error); }
};
exports.sat = async (req, res, next) => {
  try {
    const settings = await getSiteSettings();
    if (!settings.satEnabled) return res.status(404).render('error', { message: 'This page is currently unavailable.' });
    res.render('sat', {
      title: 'JDS-SAT Scholarship Aptitude Test 2026',
      description: 'Learn about the JDS-SAT scholarship aptitude test, eligibility, important dates, and available student opportunities from Jay Dynamic Solutions.',
      canonical: 'https://www.jdsolutionss.com/jds-sat',
      courses,
      satEnabled: settings.satEnabled !== false,
      collegeTrainingEnabled: settings.collegeTrainingEnabled !== false,
      coursesEnabled: settings.coursesEnabled !== false,
      satCountdownEnabled: settings.satCountdownEnabled === true,
      satCountdownAt: settings.satCountdownAt ? new Date(settings.satCountdownAt).toISOString() : '',
      message: req.query.message
    });
  } catch (error) { next(error); }
};
exports.adminDashboard = (req, res) => {
  if (!req.session.admin) return res.render('admin-login', { title: 'Admin Login', error: null });
  const allowedViews = new Set(['dashboard', 'enquiries', 'contacts', 'recruitment', 'seo', 'blog']);
  const view = allowedViews.has(req.query.view) ? req.query.view : 'dashboard';
  const seoPage = seoPageOptions.find(page => page.key === req.query.seoPage) || seoPageOptions[0];
  res.render('admin', {
    title: 'Admin Dashboard', data: req.adminData, view, search: '',
    careerJobs: req.siteSettings?.careerJobs || [],
    blogPosts: req.siteSettings?.blogPosts || [],
    seoPageOptions,
    seoPage,
    seoKeywords: getSeoKeywords(req.siteSettings, seoPage.path),
    databaseAvailable: req.adminDatabaseAvailable !== false,
    errorMessage: req.query.error || '',
    message: req.query.message || '',
  });
};
exports.notFound = (req, res) => res.status(404).render('error', { message: 'Page not found.', noindex: true });
