// Interview options, shared by the React app and the AI service (server/).

export const INTERVIEW_ROLES = [
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Developer',
  'Software Engineer',
]

export const DIFFICULTY_LEVELS = ['Beginner', 'Intermediate', 'Advanced']

export const QUESTIONS_PER_INTERVIEW = 5

export const MAX_ANSWER_LENGTH = 5000 // characters

// The original local question bank. No longer used: Groq generates the questions.
export const QUESTION_BANK = {
  'Frontend Developer': {
    Beginner: [
      'What is the difference between HTML, CSS and JavaScript, and what does each one do on a page?',
      'What is semantic HTML, and why does it matter?',
      'Explain the CSS box model.',
      'What is the difference between let, const and var in JavaScript?',
      'How would you make a web page responsive on mobile devices?',
      'What is the difference between == and === in JavaScript?',
      'What is a React component, and what are props?',
      'What is the DOM, and how does JavaScript interact with it?',
    ],
    Intermediate: [
      'What is a closure in JavaScript? Give a practical example of when you would use one.',
      'When would you use flexbox, and when would you use CSS grid?',
      'How does the useEffect hook work, and what mistakes do people commonly make with it?',
      'What is the difference between controlled and uncontrolled inputs in React?',
      'How would you handle loading, error and empty states when fetching data in a component?',
      'What steps do you take to make a custom dropdown accessible?',
      'Explain event bubbling and event delegation.',
      'Why does React need keys when rendering lists, and what can go wrong if you use the array index?',
    ],
    Advanced: [
      'A page in your React app has become slow to interact with. Walk me through how you would find and fix the cause.',
      'Compare client-side rendering, server-side rendering and static generation. How do you choose between them?',
      'How would you design the state management for a large application with both server and client state?',
      'Explain how the browser turns HTML, CSS and JavaScript into pixels, and where layout thrashing comes from.',
      'How would you design a component library that several teams depend on?',
      'What are the main causes of a poor Largest Contentful Paint, and how would you improve it?',
      'How do you protect a frontend application against cross-site scripting?',
      'How would you render a list of 100,000 rows while keeping scrolling smooth and accessible?',
    ],
  },

  'Backend Developer': {
    Beginner: [
      'What is a REST API, and what are the common HTTP methods used for?',
      'What is the difference between a 4xx and a 5xx HTTP status code? Give an example of each.',
      'What is the difference between a SQL and a NoSQL database?',
      'What is a primary key, and how is it different from a foreign key?',
      'Why should you never store passwords in plain text, and what should you do instead?',
      'What are environment variables, and why are they used for configuration?',
      'What happens on the server when it receives an HTTP request?',
      'What is input validation, and why must it happen on the server?',
    ],
    Intermediate: [
      'How do database indexes work, and what are the trade-offs of adding one?',
      'What is the N+1 query problem, and how do you fix it?',
      'Compare session-based authentication with token-based authentication.',
      'What does it mean for an API endpoint to be idempotent, and why does it matter?',
      'How would you implement pagination for an endpoint that returns a large collection?',
      'What is a database transaction, and what do the ACID properties guarantee?',
      'When would you move work into a background job queue instead of doing it during the request?',
      'How would you add caching to a slow endpoint, and how would you keep the cache correct?',
    ],
    Advanced: [
      'Design a rate limiter for an API that runs on several servers.',
      'How would you process payment webhooks reliably when they can arrive twice or out of order?',
      'Explain the trade-offs between strong and eventual consistency, with an example of where you would use each.',
      'How would you run a schema migration on a very large table without downtime?',
      'A service has intermittent latency spikes in production. How do you investigate?',
      'When would you split a monolith into services, and how would you approach it?',
      'Compare database transaction isolation levels and the anomalies each one allows.',
      'How would you design a system so that one failing dependency does not bring everything down?',
    ],
  },

  'Full Stack Developer': {
    Beginner: [
      'What happens between typing a URL in the browser and seeing the page?',
      'What is the difference between frontend and backend code, and how do they communicate?',
      'What is JSON, and why is it commonly used in web applications?',
      'What does CRUD stand for, and how does it map to HTTP methods?',
      'What is the difference between a GET and a POST request?',
      'What are cookies and local storage, and how do they differ?',
      'How would you build a simple contact form that saves submissions to a database?',
      'What is version control, and how do you use Git in a typical project?',
    ],
    Intermediate: [
      'What is CORS, why does it exist, and how do you configure it correctly?',
      'Walk me through how you would implement user login from the form to the database.',
      'How do you decide whether validation or business logic belongs on the client or the server?',
      'How would you implement file uploads, including progress on the client and storage on the server?',
      'How would you keep data shown in the UI in sync after a user updates a record?',
      'What types of tests would you write for a full stack feature, and what would each one cover?',
      'Compare polling, server-sent events and WebSockets for live updates.',
      'How would you design the database tables and API for a simple blog with comments?',
    ],
    Advanced: [
      'Design a collaborative document editor. What are the hardest parts on the client and on the server?',
      'How would you make an API change that breaks old clients without disrupting existing users?',
      'Users report that a page takes six seconds to load. How do you work out whether the problem is the client, network, server or database?',
      'How would you design multi-tenant data isolation in a SaaS application?',
      'Describe how you would set up a deployment pipeline that lets you release and roll back safely.',
      'How would you implement optimistic updates, and how do you handle conflicts and failures?',
      'Design a usage-based billing system. How do you keep the displayed balance accurate?',
      'How would you secure a full stack application against the most common web vulnerabilities?',
    ],
  },

  'Software Engineer': {
    Beginner: [
      'What is the difference between an array and a linked list?',
      'What are the main ideas of object-oriented programming?',
      'What does Big O notation describe? Give an example.',
      'What is the difference between a stack and a queue, and where would you use each?',
      'What is recursion, and what must every recursive function have?',
      'How do you approach debugging a program that gives the wrong result?',
      'What is a unit test, and why is it useful?',
      'What makes code easy for other people to read?',
    ],
    Intermediate: [
      'How does a hash table work, and how are collisions handled?',
      'What is the difference between a process and a thread?',
      'Explain dependency injection and how it makes code easier to test.',
      'How would you find duplicates in a very large list, and what is the complexity of your approach?',
      'When would you choose composition over inheritance?',
      'What do you look for when you review someone else’s code?',
      'What is a race condition, and how can you prevent one?',
      'Tell me about a design pattern you have used and the problem it solved.',
    ],
    Advanced: [
      'Design a URL shortener that handles a very high volume of reads.',
      'How would you design a distributed cache, and how would you handle a node going down?',
      'Explain the CAP theorem and how it influences real system design decisions.',
      'How do you approach refactoring a large legacy codebase with little test coverage?',
      'What causes deadlocks, and what strategies can you use to avoid them?',
      'Tell me about a difficult technical trade-off you made. How did you decide, and what would you change?',
      'How would you design a job scheduler that guarantees a job is not lost if a worker crashes?',
      'How would you define and measure the reliability of a service you own?',
    ],
  },
}
