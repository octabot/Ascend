import os
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./learning_reconciliation.db")

connect_args = {"check_same_thread": False} if "sqlite" in DATABASE_URL else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    echo=False,
    future=True
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def init_db():
    import src.models as models
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        default_skills = [
            ("MATH_01", None, "Basic Arithmetic", "Mathematics"),
            ("MATH_02", "MATH_01", "Basic Algebra", "Mathematics"),
            ("MATH_03", "MATH_02", "Advanced Algebra", "Mathematics"),
            ("MATH_04", "MATH_03", "Calculus & Optimization", "Mathematics"),
            ("CS_01", None, "Python Fundamentals", "Computer Science"),
            ("CS_02", "CS_01", "Data Structures", "Computer Science"),
            ("CS_03", "CS_02", "Algorithms & Complexity", "Computer Science"),
            ("AI_01", "MATH_03", "Linear Algebra for ML", "AI & Data Science"),
            ("AI_02", "CS_02", "Machine Learning Foundations", "AI & Data Science"),
            ("AI_03", "AI_02", "Deep Learning & NLP", "AI & Data Science"),
        ]
        for skill_id, prereq_id, skill_name, category in default_skills:
            existing = db.query(models.SkillPrerequisite).filter_by(
                skillId=skill_id, 
                prerequisiteId=prereq_id
            ).first()
            if not existing:
                prereq_entry = models.SkillPrerequisite(
                    skillId=skill_id,
                    prerequisiteId=prereq_id,
                    skillName=skill_name,
                    category=category
                )
                db.add(prereq_entry)
        db.commit()
    finally:
        db.close()
