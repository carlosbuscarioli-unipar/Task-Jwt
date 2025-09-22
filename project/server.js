const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const { initDB, getDB } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = 'sua-chave-secreta-muito-segura-aqui';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));


app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

const authenticateToken = (req, res, next) => {
  const token = req.cookies.token;

  if (!token) {
    return res.redirect('/login');
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.redirect('/login');
    }
    req.user = user;
    next();
  });
};


const redirectIfAuthenticated = (req, res, next) => {
  const token = req.cookies.token;
  
  if (token) {
    jwt.verify(token, JWT_SECRET, (err, user) => {
      if (!err) {
        return res.redirect('/tasks');
      }
      next();
    });
  } else {
    next();
  }
};


app.get('/', redirectIfAuthenticated, (req, res) => {
  res.render('index');
});

app.get('/register', redirectIfAuthenticated, (req, res) => {
  res.render('register', { error: null });
});

app.get('/login', redirectIfAuthenticated, (req, res) => {
  res.render('login', { error: null });
});


app.post('/register', async (req, res) => {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.render('register', { error: 'Username e senha são obrigatórios' });
  }

  if (password.length < 6) {
    return res.render('register', { error: 'A senha deve ter pelo menos 6 caracteres' });
  }

  const db = getDB();
  
  
  db.get('SELECT * FROM users WHERE username = ?', [username], async (err, user) => {
    if (err) {
      return res.render('register', { error: 'Erro interno do servidor' });
    }
    
    if (user) {
      return res.render('register', { error: 'Username já existe' });
    }
    
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    
    db.run('INSERT INTO users (username, password) VALUES (?, ?)', 
      [username, hashedPassword], 
      function(err) {
        if (err) {
          return res.render('register', { error: 'Erro ao criar usuário' });
        }
        
        const token = jwt.sign({ userId: this.lastID, username }, JWT_SECRET);
        res.cookie('token', token, { httpOnly: true });
        res.redirect('/tasks');
      }
    );
  });
});

app.post('/login', (req, res) => {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.render('login', { error: 'Username e senha são obrigatórios' });
  }

  const db = getDB();
  
  db.get('SELECT * FROM users WHERE username = ?', [username], async (err, user) => {
    if (err) {
      return res.render('login', { error: 'Erro interno do servidor' });
    }
    
    if (!user) {
      return res.render('login', { error: 'Credenciais inválidas' });
    }
    
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.render('login', { error: 'Credenciais inválidas' });
    }
  
    const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET);
    res.cookie('token', token, { httpOnly: true });
    res.redirect('/tasks');
  });
});

app.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.redirect('/');
});

app.get('/tasks', authenticateToken, (req, res) => {
  const db = getDB();
  
  db.all('SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC', 
    [req.user.userId], 
    (err, tasks) => {
      if (err) {
        return res.status(500).send('Erro ao carregar tarefas');
      }
      
      res.render('tasks', { 
        tasks, 
        user: req.user,
        completedCount: tasks.filter(task => task.completed).length,
        totalCount: tasks.length
      });
    }
  );
});

app.get('/tasks/new', authenticateToken, (req, res) => {
  res.render('new-task', { error: null });
});

app.post('/tasks', authenticateToken, (req, res) => {
  const { title, description } = req.body;
  
  if (!title.trim()) {
    return res.render('new-task', { error: 'Título é obrigatório' });
  }

  const db = getDB();
  
  db.run('INSERT INTO tasks (title, description, user_id, completed) VALUES (?, ?, ?, 0)', 
    [title, description || '', req.user.userId], 
    (err) => {
      if (err) {
        return res.render('new-task', { error: 'Erro ao criar tarefa' });
      }
      res.redirect('/tasks');
    }
  );
});

app.get('/tasks/edit/:id', authenticateToken, (req, res) => {
  const db = getDB();
  
  db.get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', 
    [req.params.id, req.user.userId], 
    (err, task) => {
      if (err || !task) {
        return res.redirect('/tasks');
      }
      
      res.render('edit-task', { task, error: null });
    }
  );
});

app.post('/tasks/:id', authenticateToken, (req, res) => {
  const { title, description } = req.body;
  
  if (!title.trim()) {
    const db = getDB();
    db.get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', 
      [req.params.id, req.user.userId], 
      (err, task) => {
        if (err || !task) {
          return res.redirect('/tasks');
        }
        res.render('edit-task', { task, error: 'Título é obrigatório' });
      }
    );
    return;
  }

  const db = getDB();
  
  db.run('UPDATE tasks SET title = ?, description = ? WHERE id = ? AND user_id = ?', 
    [title, description || '', req.params.id, req.user.userId], 
    (err) => {
      if (err) {
        return res.status(500).send('Erro ao atualizar tarefa');
      }
      res.redirect('/tasks');
    }
  );
});

app.post('/tasks/:id/toggle', authenticateToken, (req, res) => {
  const db = getDB();
  
  db.run('UPDATE tasks SET completed = NOT completed WHERE id = ? AND user_id = ?', 
    [req.params.id, req.user.userId], 
    (err) => {
      if (err) {
        return res.status(500).send('Erro ao atualizar tarefa');
      }
      res.redirect('/tasks');
    }
  );
});

app.post('/tasks/:id/delete', authenticateToken, (req, res) => {
  const db = getDB();
  
  db.run('DELETE FROM tasks WHERE id = ? AND user_id = ?', 
    [req.params.id, req.user.userId], 
    (err) => {
      if (err) {
        return res.status(500).send('Erro ao excluir tarefa');
      }
      res.redirect('/tasks');
    }
  );
});

initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
    console.log(`Acesse: http://localhost:${PORT}`);
  });
}).catch(err => {
  console.error('Erro ao inicializar banco de dados:', err);
});